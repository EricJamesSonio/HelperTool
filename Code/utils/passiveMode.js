'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { app, BrowserWindow, Notification, ipcMain } = require('electron');
const config = require('../config/config.js');
const ticketStore = require('./ticketStore');
const bridgeClient = require('./bridgeClient');
const { createAutomationHandler, takePassiveCommand, takePassiveMissing } = require('./automation-handler');
const { buildPassivePrimer } = require('./automationPrompt');

const FILE_NAME = 'automation-passive.json';
const MAX_BINDINGS = 200;
const DUPLICATE_MS = 20000;
const MAX_MISSING_REPLIES = 2;
const OPEN_STATES = new Set([
  'queued', 'waking', 'ready', 'uploading_images', 'prompting', 'llm_working',
  'reading_files', 'sending_files', 'sending_tree', 'applying',
]);
const WAITING_STATES = new Set(['sending_files', 'sending_tree', 'prompting']);
const DEAD_STATES = new Set(['done', 'failed', 'cancelled']);

const state = { settings: { enabled: false, fallbackActiveRepo: true }, bindings: {} };
const sessions = new Map();
const sessionMeta = new Map();
const queues = new Map();
let loaded = false;
let saveTimer = null;
let lastActivityAt = 0;
let lastBridgeProbeAt = 0;
let bridgeProbeCount = 0;
let passiveReplySequence = 0;
let lastPassiveReplyAt = 0;
let lastPassiveReplyReason = '';
let lastPassiveReplyTicketId = '';
let handlerInstance = null;
let protocolPromise = null;

if (!bridgeClient.__passivePatched) {
  const basePost = bridgeClient.post;
  bridgeClient.post = function patchedPost(pathname, ...rest) {
    if (/^\/jobs\/psv_/.test(String(pathname))) return Promise.resolve({ ok: false, passive: true });
    return basePost.call(this, pathname, ...rest);
  };
  bridgeClient.__passivePatched = true;
}

function storePath() {
  return path.join(app.getPath('userData'), FILE_NAME);
}

function protocol() {
  if (!protocolPromise) {
    const file = path.join(__dirname, '..', 'renderer', 'researcher', 'assist', 'protocol.mjs');
    protocolPromise = import(pathToFileURL(file).href);
  }
  return protocolPromise;
}

function norm(value) {
  return String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function writeNow() {
  saveTimer = null;
  try {
    const tmp = storePath() + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ settings: state.settings, bindings: state.bindings }), 'utf8');
    fs.renameSync(tmp, storePath());
  } catch (err) {
    console.error('[Passive] could not save settings:', err.message);
  }
}

function persist() {
  if (saveTimer) return;
  saveTimer = setTimeout(writeNow, 300);
  if (saveTimer.unref) saveTimer.unref();
}

process.on('exit', () => {
  if (saveTimer) {
    clearTimeout(saveTimer);
    writeNow();
  }
});

function retireStaleTickets() {
  try {
    for (const ticket of ticketStore.list({})) {
      if (ticket.passive && OPEN_STATES.has(ticket.state)) {
        ticketStore.transition(ticket.id, ticket.state, 'done', 'passive session ended');
      }
    }
  } catch (err) {
    console.error('[Passive] could not retire old sessions:', err.message);
  }
}

function load() {
  if (loaded) return;
  loaded = true;
  ticketStore.init(app);
  try {
    const data = JSON.parse(fs.readFileSync(storePath(), 'utf8'));
    if (data && data.settings) {
      state.settings.enabled = data.settings.enabled === true;
      state.settings.fallbackActiveRepo = data.settings.fallbackActiveRepo !== false;
    }
    if (data && data.bindings && typeof data.bindings === 'object') state.bindings = data.bindings;
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[Passive] starting with defaults:', err.message);
  }
  retireStaleTickets();
}

function mainWindow() {
  return BrowserWindow.getAllWindows().find((win) => !win.isDestroyed() && !win.webContents.isDestroyed()) || null;
}

function send(channel, payload) {
  const win = mainWindow();
  if (win) win.webContents.send(channel, payload);
}

function ensureHandler() {
  if (handlerInstance) return handlerInstance;
  handlerInstance = createAutomationHandler({
    ticketStore,
    docignoreUtils: require('./docignore'),
    fileOps: require('./codeOps'),
    send,
    onTransition: (ticket, _from, to) => {
      if (to !== 'awaiting_human_review') return;
      const win = mainWindow();
      if (win && win.isFocused()) return;
      const notification = new Notification({
        title: 'Automation review needed',
        body: ticket.repoName + ' - ' + ticket.appliedFiles.length + ' file(s) applied (passive)',
      });
      notification.on('click', () => {
        const target = mainWindow();
        if (!target) return;
        if (target.isMinimized()) target.restore();
        target.show();
        target.focus();
        target.webContents.send('automation:focus-ticket', ticket.id);
      });
      notification.show();
    },
  });
  return handlerInstance;
}

function listRepos() {
  const cfg = config.readConfig() || {};
  const projects = cfg.projects && typeof cfg.projects === 'object' ? cfg.projects : {};
  const recentUsage = new Map();
  for (const ticket of ticketStore.list({})) {
    const repoPath = norm(ticket.repoPath);
    const usedAt = Number(ticket.updatedAt) || Number(ticket.createdAt) || 0;
    if (repoPath && usedAt > (recentUsage.get(repoPath) || 0)) {
      recentUsage.set(repoPath, usedAt);
    }
  }
  return Object.keys(projects).map((repoPath, index) => ({
    path: repoPath,
    name: path.basename(repoPath),
    id: crypto.createHash('sha1').update(norm(repoPath)).digest('hex').slice(0, 6),
    active: cfg.activeProject === repoPath,
    index,
  })).sort((a, b) => {
    const byRecentUse = (recentUsage.get(norm(b.path)) || 0) - (recentUsage.get(norm(a.path)) || 0);
    if (byRecentUse) return byRecentUse;
    if (a.active !== b.active) return a.active ? -1 : 1;
    return a.index - b.index;
  }).map(({ index, ...repo }) => repo);
}

function tokenFor(repo, repos) {
  const same = repos.filter((item) => item.name.toLowerCase() === repo.name.toLowerCase());
  return same.length > 1 ? repo.name + '~' + repo.id : repo.name;
}

function safeUrl(value) {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    const clean = url.pathname.replace(/\/+$/, '');
    if (clean.split('/').filter(Boolean).length < 2) return '';
    return url.origin + clean;
  } catch {
    return '';
  }
}

function keyOf(body) {
  const url = safeUrl(body.conversationUrl);
  if (url) return url;
  return 'acct:' + String(body.accountId || 'unknown') + ':' + String(body.tabId || '');
}

function matchToken(rawToken, repos) {
  let token = String(rawToken || '').trim().replace(/[.,;:]+$/, '');
  try {
    token = decodeURIComponent(token);
  } catch {
    token = String(rawToken || '').trim();
  }
  const idMatch = /^(.*)~([0-9a-f]{6})$/i.exec(token);
  if (idMatch) {
    const hit = repos.find((repo) => repo.id === idMatch[2].toLowerCase());
    return hit ? { repo: hit } : {};
  }
  const named = repos.filter((repo) => repo.name.toLowerCase() === token.toLowerCase());
  if (named.length === 1) return { repo: named[0] };
  if (named.length > 1) {
    const active = named.filter((repo) => repo.active);
    if (active.length === 1) return { repo: active[0] };
    return { ambiguous: named.map((repo) => tokenFor(repo, repos)) };
  }
  return {};
}

function resolveRepo(text, body, key) {
  const repos = listRepos();
  if (!repos.length) return { error: 'no_repo', repos };
  const wantedPath = norm(body.repoPath);
  if (wantedPath) {
    const hit = repos.find((repo) => norm(repo.path) === wantedPath);
    if (hit) return { repo: hit, source: 'body', repos };
  }
  const tokens = [];
  if (body.repo) tokens.push({ token: String(body.repo), source: 'body' });
  const echo = /^[ \t>*-]*repo=(\S+)[ \t]*$/im.exec(String(text).slice(0, 6000));
  if (echo) tokens.push({ token: echo[1], source: 'echo' });
  for (const item of tokens) {
    const result = matchToken(item.token, repos);
    if (result.repo) return { repo: result.repo, source: item.source, repos };
    if (result.ambiguous) return { error: 'ambiguous', candidates: result.ambiguous, repos };
    return { error: 'unknown_repo', token: item.token, repos };
  }
  const bound = state.bindings[key];
  if (bound) {
    const hit = repos.find((repo) => norm(repo.path) === norm(bound.path));
    if (hit) return { repo: hit, source: 'binding', repos };
  }
  if (state.settings.fallbackActiveRepo) {
    const active = repos.find((repo) => repo.active);
    if (active) return { repo: active, source: 'active', repos };
  }
  return { error: 'no_repo', repos };
}

function bind(key, repoPath) {
  state.bindings[key] = { path: repoPath, at: Date.now() };
  const keys = Object.keys(state.bindings);
  if (keys.length > MAX_BINDINGS) {
    keys.sort((a, b) => state.bindings[a].at - state.bindings[b].at);
    for (const old of keys.slice(0, keys.length - MAX_BINDINGS)) delete state.bindings[old];
  }
  persist();
}

function repoQuestion(found) {
  const repos = found.repos || [];
  let head = 'HelperTool could not tell which repository this chat is for.';
  if (found.error === 'ambiguous') head = 'More than one repository matches that name.';
  if (found.error === 'unknown_repo') head = 'HelperTool does not know the repository "' + found.token + '".';
  const options = found.candidates || repos.map((repo) => tokenFor(repo, repos));
  return [
    head,
    'Resend your last reply and add exactly one of these lines directly below the marker line:',
    options.length ? options.map((item) => 'repo=' + item).join('\n') : '(no repositories are registered in HelperTool)',
  ].join('\n');
}

function isDuplicate(body, text, key) {
  const messageId = typeof body.messageId === 'string' ? body.messageId : '';
  const sig = messageId
    ? 'm:' + messageId
    : 'h:' + crypto.createHash('sha1').update(text).digest('hex');
  const meta = sessionMeta.get(key) || { sig: '', at: 0, missing: 0 };
  const window = messageId ? 6 * 3600 * 1000 : DUPLICATE_MS;
  const duplicate = meta.sig === sig && Date.now() - meta.at < window;
  meta.sig = sig;
  meta.at = Date.now();
  sessionMeta.set(key, meta);
  return duplicate;
}

function ensureTicket(repo, body, key) {
  const meta = sessions.get(key);
  if (meta) {
    const existing = ticketStore.get(meta.ticketId);
    if (existing && existing.passive && existing.repoPath === repo.path
      && !DEAD_STATES.has(existing.state) && existing.state !== 'awaiting_human_review') {
      return existing;
    }
  }
  const id = 'psv_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
  ticketStore.create({
    id,
    repoPath: repo.path,
    repoName: repo.name,
    prompt: 'Passive chat: ' + repo.name,
    accountId: String(body.accountId || 'passive'),
    serviceId: String(body.serviceId || ''),
  });
  ticketStore.update(id, { passive: true, passiveKey: key, conversationUrl: safeUrl(body.conversationUrl) });
  ticketStore.transition(id, 'draft', 'llm_working', 'passive session started');
  sessions.set(key, { ticketId: id });
  const created = ticketStore.get(id);
  send('automation:ticket', created);
  return created;
}

function rewriteEcho(text, repo) {
  return String(text).replace(/^([ \t]*repo=)(\S+)([ \t]*)$/im, (_m, a, _b, c) => a + encodeURIComponent(repo.name) + c);
}

async function toResponse(ticket, repo, command, missingList) {
  const base = { ok: true, ticketId: ticket.id, repo: repo.name };
  if (!command) return Object.assign(base, { action: 'none', reason: 'nothing_to_send' });
  const proto = await protocol();
  if (command.mode === 'send_files') {
    const files = Array.isArray(command.files) ? command.files : [];
    const contents = files.map((file) => '// ===== File: ' + file.path + ' =====\n' + file.content).join('\n\n');
    const missing = [];
    const blocked = [];
    for (const item of missingList || []) {
      if (item.reason === 'not_found') missing.push({ request: item.path, suggestions: [] });
      else blocked.push(item.path + ' (' + item.reason + ')');
    }
    return Object.assign(base, { action: 'send', text: proto.buildFilesReply({ contents, missing, blocked }) });
  }
  if (command.mode === 'send_tree') {
    return Object.assign(base, { action: 'send', text: proto.buildTreeReply({ repoName: repo.name, tree: command.tree || '' }) });
  }
  if (command.mode === 'send_retry') {
    return Object.assign(base, { action: 'send', text: String(command.text || '') });
  }
  if (command.mode === 'continue_waiting') return Object.assign(base, { action: 'wait' });
  return Object.assign(base, { action: 'none', reason: command.mode });
}

async function run(body, text, key) {
  const proto = await protocol();
  if (!proto.detectReply(text)) return { ok: true, action: 'none', reason: 'no_marker' };
  const found = resolveRepo(text, body, key);
  const meta = sessionMeta.get(key) || { sig: '', at: 0, missing: 0 };
  if (!found.repo) {
    meta.missing += 1;
    sessionMeta.set(key, meta);
    if (meta.missing > MAX_MISSING_REPLIES) return { ok: true, action: 'none', reason: 'repo_unknown' };
    return { ok: true, action: 'send', text: repoQuestion(found), reason: found.error };
  }
  meta.missing = 0;
  sessionMeta.set(key, meta);
  const repo = found.repo;
  if (isDuplicate(body, text, key)) return { ok: true, action: 'none', reason: 'duplicate' };
  if (found.source === 'echo' || found.source === 'body') bind(key, repo.path);
  lastActivityAt = Date.now();

  const ticket = ensureTicket(repo, body, key);
  let outcome;
  try {
    outcome = await ensureHandler().handleEvent({
      ticketId: ticket.id,
      kind: 'reply',
      round: (Number(ticket.round) || 0) + 1,
      text: rewriteEcho(text, repo),
      conversationUrl: body.conversationUrl,
    });
  } catch (err) {
    return { ok: false, action: 'none', reason: err && err.message ? err.message : 'passive_failed', ticketId: ticket.id };
  }
  const command = takePassiveCommand(ticket.id);
  const missing = takePassiveMissing(ticket.id);
  const current = ticketStore.get(ticket.id);
  if (current && WAITING_STATES.has(current.state)) {
    ticketStore.transition(ticket.id, current.state, 'llm_working', 'waiting for the AI reply');
    send('automation:ticket', ticketStore.get(ticket.id));
  }
  const response = await toResponse(ticket, repo, command, missing);
  if (outcome && outcome.duplicate) response.reason = 'duplicate';
  const finalTicket = ticketStore.get(ticket.id);
  response.state = finalTicket ? finalTicket.state : '';
  return response;
}

function enqueue(key, work) {
  const previous = queues.get(key) || Promise.resolve();
  const next = previous.catch(() => {}).then(work);
  queues.set(key, next);
  next.finally(() => {
    if (queues.get(key) === next) queues.delete(key);
  }).catch(() => {});
  return next;
}

async function handleReply(body) {
  load();
  const sequence = ++passiveReplySequence;
  const setReplyStatus = (reason, ticketId) => {
    if (sequence !== passiveReplySequence) return;
    lastPassiveReplyReason = String(reason || '');
    lastPassiveReplyTicketId = String(ticketId || '');
  };
  lastPassiveReplyAt = Date.now();
  setReplyStatus('received');
  const input = body && typeof body === 'object' ? body : {};
  if (!state.settings.enabled) {
    setReplyStatus('passive_disabled');
    return { ok: true, action: 'none', reason: 'passive_disabled' };
  }
  if (input.ticketId || input.jobId) {
    setReplyStatus('job_owned');
    return { ok: true, action: 'none', reason: 'job_owned' };
  }
  const text = typeof input.text === 'string' ? input.text : '';
  if (!text.trim()) {
    setReplyStatus('empty');
    return { ok: true, action: 'none', reason: 'empty' };
  }
  const key = keyOf(input);
  return enqueue(key, async () => {
    try {
      const result = await run(input, text, key);
      setReplyStatus(result.reason || result.action || (result.ok ? 'accepted' : 'failed'), result.ticketId);
      return result;
    } catch (err) {
      setReplyStatus('failed: ' + (err && err.message ? err.message : 'passive_failed'));
      throw err;
    }
  });
}

function getSettings() {
  load();
  return {
    enabled: state.settings.enabled,
    fallbackActiveRepo: state.settings.fallbackActiveRepo,
    bindingCount: Object.keys(state.bindings).length,
    lastActivityAt,
    lastBridgeProbeAt,
    bridgeProbeCount,
    lastPassiveReplyAt,
    lastPassiveReplyReason,
    lastPassiveReplyTicketId,
  };
}

function recordBridgeProbe() {
  load();
  lastBridgeProbeAt = Date.now();
  bridgeProbeCount += 1;
}

function getStatus() {
  recordBridgeProbe();
  const settings = getSettings();
  return {
    enabled: settings.enabled,
    bindings: settings.bindingCount,
    lastActivityAt,
    lastBridgeProbeAt,
    bridgeProbeCount,
    lastPassiveReplyAt,
    lastPassiveReplyReason,
    lastPassiveReplyTicketId,
  };
}

function setSettings(patch) {
  load();
  const input = patch && typeof patch === 'object' ? patch : {};
  if (typeof input.enabled === 'boolean') state.settings.enabled = input.enabled;
  if (typeof input.fallbackActiveRepo === 'boolean') state.settings.fallbackActiveRepo = input.fallbackActiveRepo;
  persist();
  return getSettings();
}

async function getPrimer(repoPath) {
  const repos = listRepos();
  const repo = repos.find((item) => norm(item.path) === norm(repoPath));
  if (!repo) throw new Error('Choose a repository first.');
  const token = tokenFor(repo, repos);
  const text = await buildPassivePrimer({ repoName: repo.name, repoPath: repo.path, repoToken: token });
  return { text, token };
}

function registerIpc() {
  load();
  ipcMain.handle('automationPassive:get', () => {
    const repos = listRepos();
    return {
      ok: true,
      settings: getSettings(),
      repos: repos.map((repo) => ({ path: repo.path, name: repo.name, token: tokenFor(repo, repos), active: repo.active })),
    };
  });
  ipcMain.handle('automationPassive:set', (_event, patch) => ({ ok: true, settings: setSettings(patch) }));
  ipcMain.handle('automationPassive:primer', async (_event, payload) => {
    try {
      const result = await getPrimer(payload && payload.repoPath);
      return { ok: true, text: result.text, token: result.token };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
  ipcMain.handle('automationPassive:clearBindings', () => {
    state.bindings = {};
    sessions.clear();
    persist();
    return { ok: true, settings: getSettings() };
  });
}

module.exports = { registerIpc, handleReply, getStatus, getSettings, setSettings, getPrimer };