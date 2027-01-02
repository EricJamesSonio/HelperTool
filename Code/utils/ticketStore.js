'use strict';

const fs = require('fs');
const path = require('path');

const MAX_RECORDS = 500;
const MAX_TIMELINE_ITEMS = 300;
const MAX_TIMELINE_TEXT = 60000;
const WRITE_DELAY_MS = 120;
const TERMINAL_STATES = new Set(['done', 'failed', 'cancelled']);
let storePath = '';
let tickets = null;
let dirty = false;
let writeTimer = null;

function snapshot(ticket) {
  if (!ticket) return null;
  if (typeof structuredClone === 'function') return structuredClone(ticket);
  return JSON.parse(JSON.stringify(ticket));
}

function appendTimeline(ticket, event) {
  const rawText = String(event.text || '');
  const truncated = rawText.length > MAX_TIMELINE_TEXT;
  const item = {
    at: Number.isFinite(event.at) ? event.at : Date.now(),
    kind: String(event.kind || 'activity'),
    title: String(event.title || 'Activity'),
    text: truncated ? rawText.slice(0, MAX_TIMELINE_TEXT) + '\n[Timeline entry truncated]' : rawText,
  };
  if (event.from) item.from = String(event.from);
  if (event.to) item.to = String(event.to);
  ticket.timeline.push(item);
  if (ticket.timeline.length > MAX_TIMELINE_ITEMS) {
    ticket.timeline.splice(0, ticket.timeline.length - MAX_TIMELINE_ITEMS);
  }
  ticket.updatedAt = item.at;
  return item;
}

function writeNow() {
  writeTimer = null;
  dirty = false;
  if (!storePath || !tickets) return;
  const tmp = storePath + '.' + process.pid + '.tmp';
  try {
    fs.mkdirSync(path.dirname(storePath), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify({ tickets }), 'utf8');
    fs.renameSync(tmp, storePath);
  } catch (err) {
    console.error('[TicketStore] write failed:', err.message);
  }
}

function persist() {
  if (!storePath || !tickets) return;
  dirty = true;
  if (writeTimer) return;
  writeTimer = setTimeout(writeNow, WRITE_DELAY_MS);
  if (writeTimer.unref) writeTimer.unref();
}

function flush() {
  if (writeTimer) {
    clearTimeout(writeTimer);
    writeTimer = null;
  }
  if (dirty) writeNow();
}

process.on('exit', flush);

function init(app) {
  if (tickets) return;
  if (!app || typeof app.getPath !== 'function') throw new Error('app.getPath is required');
  storePath = path.join(app.getPath('userData'), 'automation-tickets.json');
  try {
    const data = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    if (!data || !Array.isArray(data.tickets)) throw new Error('invalid ticket store');
    const now = Date.now();
    const loaded = data.tickets.filter((ticket) => ticket && typeof ticket.id === 'string');
    for (const ticket of loaded) {
      if (!Array.isArray(ticket.events)) ticket.events = [];
      if (!Array.isArray(ticket.log)) ticket.log = [];
      if (!Array.isArray(ticket.timeline)) ticket.timeline = [];
      if (!Array.isArray(ticket.processedEventIds)) ticket.processedEventIds = [];
      if (ticket.state === 'awaiting_next') {
        const previous = ticket.events.slice().reverse()
          .find((event) => event && typeof event.to === 'string' && event.to !== 'awaiting_next');
        ticket.state = previous ? previous.to : 'llm_working';
      }
    }
    const active = loaded.filter((ticket) => !TERMINAL_STATES.has(ticket.state));
    const terminal = loaded
      .filter((ticket) => TERMINAL_STATES.has(ticket.state) && now - ticket.updatedAt < 30 * 24 * 60 * 60 * 1000)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, Math.max(0, MAX_RECORDS - active.length));
    tickets = active.concat(terminal).sort((a, b) => a.createdAt - b.createdAt);
    persist();
  } catch (err) {
    tickets = [];
    if (err.code !== 'ENOENT') console.error('[TicketStore] starting fresh:', err.message);
    persist();
  }
}

function requireInit() {
  if (!tickets) throw new Error('TicketStore.init(app) must be called first');
}

function create(input = {}) {
  requireInit();
  if (!input.repoPath || !String(input.prompt || '').trim() || !input.accountId) {
    throw new Error('repoPath, prompt and accountId are required');
  }
  const now = Date.now();
  const title = String(input.title || String(input.prompt).trim().split(/\r?\n/)[0]).slice(0, 100) || 'Automation task';
  const images = Array.isArray(input.images)
    ? input.images.map((image) => ({
      name: String((image && image.name) || 'image'),
      mimeType: String((image && image.mimeType) || ''),
      size: Number(image && image.size) || 0,
    }))
    : [];
  const ticket = {
    id: input.id || 'tkt_' + now.toString(36) + Math.random().toString(36).slice(2, 7),

    title,
    repoPath: input.repoPath,
    repoName: input.repoName || path.basename(input.repoPath),
    prompt: input.prompt,
    images,
    skill: input.skill || '',
    accountId: input.accountId,
    tabId: String(input.tabId || ''),
    serviceId: input.serviceId || '',
    passive: input.passive === true,
    state: 'draft',
    round: 0,
    formatRetryCount: 0,
    progressReplyCount: 0,
    imagePromptRecoveryCount: 0,
    sentFiles: [],
    appliedFiles: [],
    failedFiles: [],
    historyId: null,
    conversationUrl: '',
    createdAt: now,
    updatedAt: now,
    events: [],
    log: [],
    timeline: [],
    processedEventIds: [],
    reviewAcked: false,
    error: '',
  };
  if (tickets.some((item) => item.id === ticket.id)) throw new Error('ticket_already_exists');
  appendTimeline(ticket, { at: now, kind: 'task', title: 'Task submitted', text: ticket.prompt });
  tickets.push(ticket);
  persist();
  return snapshot(ticket);
}

function get(id) {
  requireInit();
  return snapshot(tickets.find((ticket) => ticket.id === id));
}

function list(...args) {
  requireInit();
  const filter = args[0] || {};
  const hidePassive = args.length === 0;
  return tickets
    .filter((ticket) => !(hidePassive && ticket.passive)
      && (!filter.repoPath || ticket.repoPath === filter.repoPath)
      && (!filter.state || ticket.state === filter.state))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(snapshot);
}

function update(id, patch = {}) {
  requireInit();
  const ticket = tickets.find((item) => item.id === id);
  if (!ticket) return null;
  Object.assign(ticket, patch, { updatedAt: Date.now() });
  persist();
  return snapshot(ticket);
}

function transition(id, fromExpected, to, note = '') {
  requireInit();
  const ticket = tickets.find((item) => item.id === id);
  const expected = Array.isArray(fromExpected) ? fromExpected : [fromExpected];
  if (!ticket || !expected.includes(ticket.state)) return false;
  const at = Date.now();
  const from = ticket.state;
  ticket.events.push({ at, from, to, note: String(note || '') });
  ticket.log.push({ at, level: 'info', msg: note || (ticket.state + ' -> ' + to) });
  ticket.state = to;
  appendTimeline(ticket, {
    at,
    kind: 'state',
    title: ticket.state,
    text: String(note || ''),
    from,
    to,
  });
  persist();
  return true;
}

function log(id, level, msg) {
  requireInit();
  const ticket = tickets.find((item) => item.id === id);
  if (!ticket) return null;
  const at = Date.now();
  ticket.log.push({ at, level: level || 'info', msg: String(msg || '') });
  appendTimeline(ticket, { at, kind: 'log', title: level || 'info', text: String(msg || '') });
  persist();
  return snapshot(ticket);
}

function addTimeline(id, event = {}) {
  requireInit();
  const ticket = tickets.find((item) => item.id === id);
  if (!ticket) return null;
  const item = appendTimeline(ticket, event);
  persist();
  return snapshot(item);
}

function recordProcessedEvent(id, eventId) {
  requireInit();
  const ticket = tickets.find((item) => item.id === id);
  if (!ticket || typeof eventId !== 'string' || !eventId) return false;
  if (!Array.isArray(ticket.processedEventIds)) ticket.processedEventIds = [];
  if (ticket.processedEventIds.includes(eventId)) return false;
  ticket.processedEventIds.push(eventId);
  if (ticket.processedEventIds.length > 1000) {
    ticket.processedEventIds.splice(0, ticket.processedEventIds.length - 1000);
  }
  persist();
  return true;
}

function remove(id) {
  requireInit();
  const before = tickets.length;
  tickets = tickets.filter((ticket) => ticket.id !== id);
  if (tickets.length !== before) persist();
  return tickets.length !== before;
}

function markReviewed(id) {
  const ticket = get(id);
  if (!ticket || ticket.state !== 'awaiting_human_review') return false;
  update(id, { reviewAcked: true });
  return transition(id, 'awaiting_human_review', 'done', 'reviewed');
}

function markReverted(id, historyId) {
  const ticket = get(id);
  if (!ticket || ticket.state !== 'awaiting_human_review') return false;
  update(id, { historyId: historyId || ticket.historyId, reviewAcked: true });
  return transition(id, 'awaiting_human_review', 'done', 'reverted');
}

module.exports = {
  init, create, get, list, update, transition, log, addTimeline, recordProcessedEvent, remove, markReviewed, markReverted, flush,
};