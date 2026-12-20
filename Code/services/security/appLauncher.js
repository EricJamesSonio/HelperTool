'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const LAUNCH_SCRIPTS = ['dev', 'start:dev', 'develop', 'serve', 'start'];
const BLOCK_RE = /\b(?:electron|jest|vitest|mocha|playwright|cypress|storybook)\b/i;
const FRONT_RE = /\b(?:next|vite|nuxt|ng serve|react-scripts|svelte-kit|vue-cli-service|astro|webpack serve|webpack-dev-server|parcel)\b/i;
const BACK_RE = /\b(?:nest|nodemon|ts-node|tsx|fastify|express|node)\b/i;
const MULTI_RE = /concurrently|npm-run-all|run-p\b|run-s\b|--prefix|--workspaces?|--filter|\bcd\s/i;
const PRINTED_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d{2,5}/gi;
const ANSI_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const READY_TIMEOUT_MS = 90000;
const POLL_MS = 700;
const MAX_LOG_LINES = 60;
const TAIL_LINES = 25;
const DEFAULT_SOURCE_PREFIX = 'default port of ';

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return null;
  }
}

function toRel(repoPath, dir) {
  return path.relative(repoPath, dir).split(path.sep).join('/');
}

function runner(repoPath, dir) {
  for (const base of [dir, repoPath]) {
    if (fs.existsSync(path.join(base, 'pnpm-lock.yaml'))) return 'pnpm run ';
    if (fs.existsSync(path.join(base, 'yarn.lock'))) return 'yarn run ';
    if (fs.existsSync(path.join(base, 'bun.lockb')) || fs.existsSync(path.join(base, 'bun.lock'))) return 'bun run ';
  }
  return 'npm run ';
}

function pickScript(scripts) {
  for (const name of LAUNCH_SCRIPTS) {
    const body = scripts[name];
    if (typeof body !== 'string' || !body.trim()) continue;
    if (BLOCK_RE.test(body)) continue;
    return name;
  }
  return null;
}

function kindOf(body, rel) {
  if (FRONT_RE.test(body)) return 'frontend';
  if (BACK_RE.test(body)) return 'backend';
  const folder = String(rel || '').toLowerCase();
  if (/(back|api|server|service)/.test(folder)) return 'backend';
  if (/(front|web|client|ui|app|site)/.test(folder)) return 'frontend';
  return 'app';
}

function needsInstall(repoPath, dir, pkg) {
  if (!pkg) return false;
  const count = Object.keys(Object.assign({}, pkg.dependencies, pkg.devDependencies)).length;
  if (!count) return false;
  return !fs.existsSync(path.join(dir, 'node_modules')) && !fs.existsSync(path.join(repoPath, 'node_modules'));
}

function planLaunch(repoPath, roots) {
  const found = [];
  const skipped = [];
  for (const dir of roots) {
    const rel = toRel(repoPath, dir);
    const pkg = readJson(path.join(dir, 'package.json'));
    const scripts = pkg && pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
    const name = pickScript(scripts);
    let item = null;
    if (name) {
      const body = String(scripts[name]);
      item = { rel, cwd: dir, name, body, command: runner(repoPath, dir) + name, kind: kindOf(body, rel) };
    } else if (fs.existsSync(path.join(dir, 'artisan'))) {
      item = { rel, cwd: dir, name: 'artisan serve', body: 'php artisan serve', command: 'php artisan serve', kind: 'app' };
    }
    if (!item) continue;
    if (needsInstall(repoPath, dir, pkg)) {
      skipped.push({ rel, reason: 'its dependencies are not installed' });
      continue;
    }
    found.push(item);
  }

  const rootItem = found.find((item) => item.rel === '');
  const others = found.filter((item) => item.rel !== '');
  let items = found;
  if (rootItem && others.length) {
    const spansFolders = MULTI_RE.test(rootItem.body) || others.some((item) => rootItem.body.indexOf(item.rel) !== -1);
    items = spansFolders ? [rootItem] : others;
  }
  return { items, skipped };
}

function isLocalUrl(url) {
  try {
    const host = new URL(url).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (host === 'localhost' || host === '::1') return true;
    return /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host);
  } catch (e) {
    return false;
  }
}

async function probe(url) {
  try {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(1500),
      headers: { 'User-Agent': 'ES Code-SecurityTest/1' },
    });
    try {
      if (res.body) await res.body.cancel();
    } catch (e) {
      /* the body was already closed */
    }
    return true;
  } catch (e) {
    return false;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeOrigin(value) {
  try {
    const url = new URL(value);
    let host = url.hostname;
    if (host === '0.0.0.0' || host === '[::]' || host === '[::1]') host = 'localhost';
    return url.protocol + '//' + host + (url.port ? ':' + url.port : '');
  } catch (e) {
    return '';
  }
}

function launchEnv() {
  let base = process.env;
  try {
    base = require('../consoleEnv').childEnv({}) || process.env;
  } catch (e) {
    base = process.env;
  }
  return Object.assign({}, base, { BROWSER: 'none', FORCE_COLOR: '0', NO_COLOR: '1' });
}

function kindMatches(item, candidate) {
  if (item.kind === 'app') return true;
  return candidate.kind === item.kind || candidate.kind === 'unknown';
}

function sourceMatches(item, candidate) {
  if (!item.rel) return true;
  return candidate.sources.some((s) => {
    if (s.indexOf(item.rel + '/') === 0) return true;
    return s.indexOf(DEFAULT_SOURCE_PREFIX) === 0 && candidate.kind === item.kind;
  });
}

function ownedCandidates(item, candidates) {
  return candidates.filter((c) => c.local && kindMatches(item, c) && sourceMatches(item, c));
}

function isItemRunning(item, candidates, targetUp) {
  const owned = ownedCandidates(item, candidates);
  if (owned.length) return owned.some((c) => c.reachable);
  return targetUp;
}

function blockedFor(item, items, candidates) {
  const mine = new Set(ownedCandidates(item, candidates).map((c) => normalizeOrigin(c.url)));
  const blocked = new Set();
  for (const other of items) {
    if (other === item) continue;
    for (const c of ownedCandidates(other, candidates)) {
      const origin = normalizeOrigin(c.url);
      if (origin && !mine.has(origin)) blocked.add(origin);
    }
  }
  return blocked;
}

function startItem(item, send, env) {
  const handle = { item, label: item.rel || 'app', child: null, printed: [], tail: [], exited: false, code: null, lines: 0, readyUrl: '' };
  try {
    handle.child = spawn(item.command, {
      cwd: item.cwd,
      shell: true,
      windowsHide: true,
      detached: process.platform !== 'win32',
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    handle.exited = true;
    handle.tail.push('Could not start: ' + e.message);
    return handle;
  }

  const onData = (chunk) => {
    const text = String(chunk).replace(ANSI_RE, '');
    const urls = text.match(PRINTED_RE);
    if (urls) {
      for (const raw of urls) {
        const origin = normalizeOrigin(raw);
        if (origin && handle.printed.indexOf(origin) === -1) handle.printed.push(origin);
      }
    }
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      handle.tail.push(trimmed);
      if (handle.tail.length > TAIL_LINES) handle.tail.shift();
      if (handle.lines < MAX_LOG_LINES) {
        handle.lines += 1;
        send({ type: 'log', text: '[' + handle.label + '] ' + trimmed.slice(0, 200) });
      }
    }
  };

  handle.child.stdout.on('data', onData);
  handle.child.stderr.on('data', onData);
  handle.child.on('error', (e) => {
    handle.exited = true;
    handle.tail.push('Could not start: ' + e.message);
  });
  handle.child.on('exit', (code) => {
    handle.exited = true;
    handle.code = code;
  });
  return handle;
}

async function waitReady(handle, fallbackUrls, deadline, blocked) {
  const skip = blocked || new Set();
  while (Date.now() < deadline) {
    const urls = handle.printed.concat(fallbackUrls).filter((url) => !skip.has(normalizeOrigin(url)));
    for (const url of urls) {
      if (await probe(url)) return normalizeOrigin(url);
    }
    if (handle.exited) return '';
    await sleep(POLL_MS);
  }
  return '';
}

async function ensureRunning(options) {
  const send = typeof options.send === 'function' ? options.send : () => {};
  const detected = options.detected || null;
  const savedUrl = String(options.savedUrl || '').trim();
  const idle = { started: [], failures: [], notes: [], target: '', stop: async () => {} };

  const target = savedUrl || (detected && detected.best ? detected.best.url : '');
  if (target && !isLocalUrl(target)) {
    send({ type: 'log', text: 'The target is not a local address, so the app will not be started.' });
    return idle;
  }

  const targetUp = target ? await probe(target) : false;
  const candidates = detected && Array.isArray(detected.candidates) ? detected.candidates : [];

  let plan = { items: [], skipped: [] };
  try {
    plan = planLaunch(options.repoPath, require('./engine').projectRoots(options.repoPath));
  } catch (e) {
    plan = { items: [], skipped: [] };
  }
  for (const entry of plan.skipped) {
    idle.failures.push('Could not start ' + (entry.rel || 'the app') + ' because ' + entry.reason + '. Install them and run again.');
  }

  const toStart = plan.items.filter((item) => !isItemRunning(item, candidates, targetUp));
  if (!toStart.length) {
    if (!targetUp && !plan.items.length) {
      idle.notes.push('The app is not answering and no start script was found, so it could not be started automatically.');
    } else {
      send({ type: 'log', text: 'The app is already running, so nothing is started.' });
    }
    return idle;
  }

  send({ type: 'stage', text: 'Starting the app (' + toStart.map((item) => item.command + ' in ' + (item.rel || 'the repo root')).join(', ') + ')' });
  const env = launchEnv();
  const handles = toStart.map((item) => startItem(item, send, env));
  const deadline = Date.now() + READY_TIMEOUT_MS;

  const results = await Promise.all(
    handles.map((handle) => {
      const owned = ownedCandidates(handle.item, candidates).map((c) => c.url);
      const fallback = toStart.length === 1 && target ? owned.concat([target]) : owned;
      const blocked = blockedFor(handle.item, plan.items, candidates);
      return waitReady(handle, fallback, deadline, blocked);
    })
  );

  const failures = idle.failures.slice();
  handles.forEach((handle, index) => {
    handle.readyUrl = results[index];
    if (handle.readyUrl) {
      send({ type: 'log', text: handle.label + ' is answering at ' + handle.readyUrl });
    } else {
      const reason = handle.exited ? 'stopped early' : 'did not answer within ' + Math.round(READY_TIMEOUT_MS / 1000) + ' s';
      failures.push('"' + handle.item.command + '" in ' + handle.label + ' ' + reason + (handle.tail.length ? '. Last output: ' + handle.tail.slice(-3).join(' | ') : '.'));
    }
  });

  const front = handles.find((handle) => handle.item.kind === 'frontend' && handle.readyUrl);
  const any = handles.find((handle) => handle.readyUrl);
  const chosen = front ? front.readyUrl : target || (any ? any.readyUrl : '');

  const notes = handles
    .filter((handle) => handle.readyUrl)
    .map((handle) => 'The app was not running, so the test started "' + handle.item.command + '" in ' + handle.label + ' and stops it afterwards.');

  const stop = async () => {
    let killTree = null;
    try {
      killTree = require('../consoleRunner').killTree;
    } catch (e) {
      killTree = null;
    }
    for (const handle of handles) {
      if (!handle.child) continue;
      try {
        if (killTree) killTree(handle.child);
        else handle.child.kill();
      } catch (e) {
        /* already gone */
      }
    }
    await sleep(400);
  };

  return {
    started: handles.map((handle) => ({ label: handle.label, command: handle.item.command, url: handle.readyUrl })),
    failures,
    notes,
    target: chosen,
    stop,
  };
}

module.exports = { planLaunch, ensureRunning, probe, ownedCandidates, isItemRunning };