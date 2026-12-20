'use strict';

const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const running = new Set();
const active = new Set();

const loaded = {};

function lazy(name, rel) {
  if (!loaded[name]) loaded[name] = require(rel);
  return loaded[name];
}

const engine = () => lazy('engine', '../services/security/engine');
const audit = () => lazy('audit', '../services/security/audit');
const reportFile = () => lazy('reportFile', '../services/security/reportFile');
const markdownReport = () => lazy('markdownReport', '../services/security/markdownReport');
const targetGuard = () => lazy('targetGuard', '../services/security/targetGuard');
const targetDetector = () => lazy('targetDetector', '../services/security/targetDetector');
const appLauncher = () => lazy('appLauncher', '../services/security/appLauncher');
const consoleDb = () => lazy('consoleDb', '../database/consoleDb');

let storeDir = '';
let storeReady = false;

function reportStore() {
  const store = lazy('reportStore', '../services/security/reportStore');
  if (!storeReady) {
    store.init(storeDir);
    storeReady = true;
  }
  return store;
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function defaultSettings() {
  return { targetUrl: '', safeMode: true, confirmedHosts: [] };
}

function sendProgress(getMainWindow, repoPath, data) {
  try {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('repoConsole:event', { repoPath, event: 'security-progress', data });
    }
  } catch (e) {
    /* the window may be closing */
  }
}

function resolveTarget(settings, detected, launch, send) {
  const saved = String(settings.targetUrl || '').trim();
  if (saved) return { settings, source: 'saved', assumptions: [] };

  const best = detected && detected.best ? detected.best : null;
  const url = launch.target || (best ? best.url : '');
  if (!url) {
    send({ type: 'log', text: 'No local app URL could be detected.' });
    return { settings, source: 'none', assumptions: [] };
  }

  const fromLaunch = !!launch.target && (!best || launch.target !== best.url);
  const origin = fromLaunch ? 'the output of the app that was started' : best && best.sources[0] ? best.sources[0] : 'the project files';
  send({ type: 'log', text: 'Auto-detected target ' + url + ' (' + origin + ')' });
  const confident = !detected || detected.confident || !!launch.target;
  const note =
    'The target URL ' +
    url +
    ' was auto-detected from ' +
    origin +
    '.' +
    (confident ? '' : ' Other URLs were also found, so check that this is your app and change it in the Target box if it is wrong.');
  return { settings: Object.assign({}, settings, { targetUrl: url }), source: 'auto', assumptions: [note] };
}

async function localOrigins(repoPath, profile, targetUrl) {
  let base;
  try {
    base = new URL(targetUrl);
  } catch (e) {
    return [];
  }
  if (!targetGuard().check(targetUrl, []).allowed) return [];
  let found = null;
  try {
    found = await targetDetector().detect(repoPath, profile);
  } catch (e) {
    found = null;
  }
  if (!found) return [];
  const origins = [];
  for (const candidate of found.candidates) {
    if (!candidate.local || !candidate.reachable) continue;
    try {
      const origin = new URL(candidate.url).origin;
      if (origin !== base.origin && origins.indexOf(origin) === -1) origins.push(origin);
    } catch (e) {
      /* skip an unreadable candidate */
    }
  }
  return origins;
}

function launchSummary(launch) {
  return { started: launch.started, failures: launch.failures, notes: launch.notes };
}

function register({ app, config, getMainWindow }) {
  storeDir = path.join(app.getPath('userData'), 'repo-console');

  app.on('before-quit', () => {
    for (const launch of active) {
      try {
        launch.stop();
      } catch (e) {
        /* the process may already be gone */
      }
    }
  });

  function knownRepo(repoPath) {
    if (typeof repoPath !== 'string' || !repoPath) throw httpError(400, 'No repository selected.');
    let projects = {};
    try {
      projects = config.readConfig().projects || {};
    } catch (e) {
      projects = {};
    }
    if (!projects[repoPath]) throw httpError(403, 'This repository is not known to the helper.');
    if (!fs.existsSync(repoPath)) throw httpError(400, 'The repository folder was not found.');
    return repoPath;
  }

  function handle(channel, fn) {
    ipcMain.handle(channel, async (event, payload) => {
      try {
        const out = await fn(payload || {});
        return Object.assign({ ok: true }, out);
      } catch (e) {
        return { ok: false, error: e.message || 'Request failed', status: e.status || 500 };
      }
    });
  }

  handle('security:detect', ({ repoPath }) => {
    knownRepo(repoPath);
    const profile = engine().detectStack(repoPath);
    try {
      consoleDb().saveSecurityProfile(repoPath, profile);
    } catch (e) {
      /* history db is optional */
    }
    return { profile };
  });

  handle('security:detectTarget', async ({ repoPath }) => {
    knownRepo(repoPath);
    let profile = null;
    try {
      profile = consoleDb().getSecurityProfile(repoPath);
    } catch (e) {
      profile = null;
    }
    if (!profile) profile = engine().detectStack(repoPath);
    const target = await targetDetector().detect(repoPath, profile);
    return { target };
  });

  handle('security:getSettings', ({ repoPath }) => {
    knownRepo(repoPath);
    const settings = consoleDb().getSecuritySettings(repoPath) || defaultSettings();
    const profile = consoleDb().getSecurityProfile(repoPath);
    let lastReport = null;
    let history = [];
    try {
      const store = reportStore();
      lastReport = store.getLast(repoPath);
      history = store.getHistory(repoPath);
    } catch (e) {
      lastReport = null;
      history = [];
    }
    return { settings, profile, lastReport, history };
  });

  handle('security:setSettings', ({ repoPath, targetUrl, safeMode, confirmHost }) => {
    knownRepo(repoPath);
    const current = consoleDb().getSecuritySettings(repoPath) || defaultSettings();
    const url = String(targetUrl || '').trim();

    if (!url) {
      const saved = Object.assign({}, current, { targetUrl: '', safeMode: safeMode !== false });
      consoleDb().saveSecuritySettings(repoPath, saved);
      return { settings: saved };
    }

    const result = targetGuard().check(url, current.confirmedHosts);
    if (!result.allowed && !confirmHost) {
      return { needsConfirm: true, reason: result.reason, hostname: result.hostname };
    }

    const confirmedHosts = current.confirmedHosts.slice();
    if (!result.allowed && confirmHost && result.hostname && !confirmedHosts.includes(result.hostname)) {
      confirmedHosts.push(result.hostname);
    }

    const saved = { targetUrl: url, safeMode: safeMode !== false, confirmedHosts };
    consoleDb().saveSecuritySettings(repoPath, saved);
    return { settings: saved };
  });

  handle('security:run', async ({ repoPath }) => {
    knownRepo(repoPath);
    if (running.has(repoPath)) throw httpError(409, 'A security test is already running for this repository.');
    running.add(repoPath);
    const send = (data) => sendProgress(getMainWindow, repoPath, Object.assign({ at: Date.now() }, data));
    let launch = null;
    try {
      const settings = consoleDb().getSecuritySettings(repoPath) || defaultSettings();
      send({ type: 'stage', text: 'Detecting the project stack' });
      const profile = engine().detectStack(repoPath);
      try {
        consoleDb().saveSecurityProfile(repoPath, profile);
      } catch (e) {
        /* history db is optional */
      }

      send({ type: 'stage', text: 'Checking what is already running' });
      let detected = null;
      try {
        detected = await targetDetector().detect(repoPath, profile);
      } catch (e) {
        detected = null;
      }

      launch = await appLauncher().ensureRunning({
        repoPath,
        detected,
        savedUrl: String(settings.targetUrl || '').trim(),
        send,
      });
      active.add(launch);

      const resolved = resolveTarget(settings, detected, launch, send);
      const targetUrl = resolved.settings.targetUrl || '';
      const extraOrigins = targetUrl ? await localOrigins(repoPath, profile, targetUrl) : [];

      const report = await audit().runAudit({
        repoPath,
        profile,
        settings: resolved.settings,
        targetSource: resolved.source,
        extraAssumptions: resolved.assumptions.concat(launch.notes, launch.failures),
        extraOrigins,
        launch: launchSummary(launch),
        onProgress: send,
      });

      send({ type: 'stage', text: 'Saving the report to the repository' });
      try {
        reportFile().save(repoPath, report);
        send({ type: 'log', text: 'Saved the report to ' + report.savedFile });
      } catch (e) {
        report.saveError = e.message;
        send({ type: 'log', text: 'Could not save the report file: ' + e.message });
      }
      if (!report.markdown) {
        try {
          report.markdown = markdownReport().build(report);
        } catch (e) {
          report.markdown = '';
        }
      }

      let history = [];
      try {
        const store = reportStore();
        store.save(repoPath, report);
        history = store.getHistory(repoPath);
      } catch (e) {
        console.error('[Security] Could not save the report:', e.message);
        history = [];
      }
      return { report, history, profile };
    } finally {
      if (launch) {
        send({ type: 'stage', text: launch.started.length ? 'Stopping the app that was started' : 'Finishing' });
        try {
          await launch.stop();
        } catch (e) {
          /* the process may already be gone */
        }
        active.delete(launch);
      }
      running.delete(repoPath);
    }
  });
}

module.exports = { register };