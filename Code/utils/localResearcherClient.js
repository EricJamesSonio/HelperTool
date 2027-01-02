'use strict';

const bridgeToken = require('./bridge-token');
const page = require('./claudePage');
const ticketStore = require('./ticketStore');

const NEW_CHAT_URL = 'https://claude.ai/new';
const jobs = new Map();

const tabs = () => require('../ipc/researcher_ipc.js');

function httpError(status, reason) {
  const err = new Error(reason);
  err.status = status;
  err.body = { ok: false, reason };
  err.retryable = false;
  return err;
}

function runningOn(accountId, exceptId) {
  return [...jobs.values()].some((job) => job.running && job.accountId === accountId && job.id !== exceptId);
}

function release(job) {
  const shared = [...jobs.values()].some((other) => other !== job && other.running && other.tabId === job.tabId);
  if (!shared) tabs().releaseJobTab(job.tabId);
}

async function emit(job, event) {
  const port = bridgeToken.getPort('helper');
  const res = await fetch('http://127.0.0.1:' + port + '/event', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-local-token': bridgeToken.getToken() },
    body: JSON.stringify(Object.assign({ ticketId: job.id }, event)),
  });
  if (!res.ok) throw new Error('event_rejected_' + res.status);
}

const emitState = (job, state, note) => emit(job, { kind: 'state', state, note, round: job.round });

async function assertTabIsFree(wc) {
  const current = await page.snapshot(wc);
  if (current.busy) throw new Error('tab_busy: the AI is still replying in that tab');
  if (current.draft) throw new Error('tab_has_draft: clear the unsent text in that tab and send the ticket again');
}

async function runTurn(job, text, turn) {
  const stopped = () => job.closed || job.turn !== turn;
  try {
    const wc = tabs().getJobContents(job.tabId);
    if (!wc) throw new Error('tab_missing');
    if (job.round === 0) await emitState(job, 'waking', 'opening the account tab');
    await page.waitForComposer(wc);
    if (stopped()) return;
    if (text !== null) {
      if (job.existingTab && turn === 1) await assertTabIsFree(wc);
      job.lastText = (await page.snapshot(wc)).text;
      await emitState(job, 'prompting', 'typing into the AI chat');
      await page.send(wc, text);
    }
    await emitState(job, 'llm_working', 'waiting for the AI reply');
    const reply = await page.waitForReply(wc, job.lastText, stopped);
    if (reply === null || stopped()) return;
    job.lastText = reply;
    job.round += 1;
    job.running = false;
    await emit(job, { kind: 'reply', text: reply, round: job.round, conversationUrl: wc.getURL() });
  } catch (err) {
    if (stopped()) return;
    job.running = false;
    release(job);
    await emit(job, { kind: 'failed', reason: err.message, note: err.message })
      .catch((failure) => console.error('[LocalResearcher] could not report failure:', failure.message));
  }
}

function startTurn(job, text) {
  job.running = true;
  job.turn += 1;
  const turn = job.turn;
  setImmediate(() => {
    runTurn(job, text, turn).catch((err) => console.error('[LocalResearcher] turn failed:', err.message));
  });
}

function trackJob(id, accountId, tabId, existingTab) {
  const job = {
    id,
    accountId,
    tabId,
    existingTab,
    round: 0,
    turn: 0,
    lastText: '',
    running: false,
    closed: false,
  };
  jobs.set(id, job);
  return job;
}

function addJob(id, accountId, url) {
  return trackJob(id, accountId, tabs().openJobTab(accountId, url), false);
}

function sendToTab(body, tabId) {
  const instance = tabs().listInstances().find((item) => item.id === tabId);
  if (!instance) return { ok: false, reason: 'tab_missing' };
  if (!instance.supported) return { ok: false, reason: 'service_mismatch' };
  if (runningOn(instance.accountId, body.ticketId)) return { ok: false, reason: 'account_busy' };
  const wc = tabs().getJobContents(tabId);
  if (!wc) return { ok: false, reason: 'tab_missing' };
  wc.setBackgroundThrottling(false);
  startTurn(trackJob(body.ticketId, instance.accountId, tabId, true), body.prompt);
  return { ok: true };
}

function createJob(body) {
  if (Array.isArray(body.images) && body.images.length) return { ok: false, reason: 'images_not_supported_yet' };
  const ticket = ticketStore.get(body.ticketId);
  if (ticket && ticket.tabId) return sendToTab(body, ticket.tabId);
  const account = tabs().listAccounts().find((item) => item.tabId === body.accountId);
  if (!account) return { ok: false, reason: 'tab_missing' };
  if (runningOn(body.accountId, body.ticketId)) return { ok: false, reason: 'account_busy' };
  startTurn(addJob(body.ticketId, body.accountId, NEW_CHAT_URL), body.prompt);
  return { ok: true };
}

function resumeJob(id, body) {
  if (runningOn(body.accountId, id)) return { ok: false, reason: 'account_busy' };
  let job = jobs.get(id);
  if (!job || !tabs().getJobContents(job.tabId)) {
    if (!body.conversationUrl) return { ok: false, reason: 'conversation_not_found' };
    job = addJob(id, body.accountId, body.conversationUrl);
    job.round = Number(body.round) || 1;
  }
  const wc = tabs().getJobContents(job.tabId);
  if (body.conversationUrl && !wc.getURL().startsWith(body.conversationUrl)) {
    wc.loadURL(body.conversationUrl).catch(() => {});
  }
  job.closed = false;
  return { ok: true, job: { id, awaitingHumanReview: true } };
}

function nextStep(job, body) {
  if (body.mode === 'stop' || body.mode === 'hold_for_review') {
    job.closed = body.mode === 'stop';
    job.running = false;
    release(job);
    return { ok: true };
  }
  if (body.mode === 'continue_waiting') {
    startTurn(job, null);
    return { ok: true };
  }
  let text = String(body.text || '');
  if (body.mode === 'send_files') {
    text = (body.files || []).map((file) => '// ===== File: ' + file.path + ' =====\n' + file.content).join('\n\n');
  }
  if (body.mode === 'send_tree') text = String(body.tree || '');
  if (!text) return { ok: false, reason: 'nothing_to_send' };
  startTurn(job, text);
  return { ok: true };
}

function cancelJob(job) {
  job.closed = true;
  job.running = false;
  release(job);
  setImmediate(() => {
    emit(job, { kind: 'cancelled', note: 'cancelled by user' })
      .catch((err) => console.error('[LocalResearcher] cancel event failed:', err.message));
  });
  return { ok: true };
}

async function get(pathname) {
  const route = String(pathname).split('?')[0];
  if (route === '/health') return { ok: true, version: 'local', bridge: 'researcher/v1' };
  if (route === '/accounts') {
    return tabs().listAccounts().map((account) => (
      runningOn(account.tabId) ? Object.assign({}, account, { state: 'busy' }) : account
    ));
  }
  if (route === '/instances') {
    return tabs().listInstances().map((instance) => (
      Object.assign({}, instance, { busy: runningOn(instance.accountId) })
    ));
  }
  const match = /^\/jobs\/([^/]+)(\/events)?$/.exec(route);
  const job = match && jobs.get(decodeURIComponent(match[1]));
  if (!job) throw httpError(404, 'job_missing');
  if (match[2]) return { events: [], lastSeq: 0 };
  return { ok: true, id: job.id, running: job.running, round: job.round };
}

async function post(pathname, body = {}) {
  const route = String(pathname);
  if (route === '/jobs') return createJob(body);
  const match = /^\/jobs\/([^/]+)\/(next|resume|retry-prompt|cancel)$/.exec(route);
  if (!match) throw httpError(404, 'not_found');
  const id = decodeURIComponent(match[1]);
  if (match[2] === 'resume') return resumeJob(id, body);
  const job = jobs.get(id);
  if (!job) throw httpError(404, 'job_missing');
  if (match[2] === 'cancel') return cancelJob(job);
  if (match[2] === 'retry-prompt') {
    job.closed = false;
    startTurn(job, String(body.prompt || ''));
    return { ok: true };
  }
  return nextStep(job, body);
}

const client = {
  get,
  post,
  request: (method, pathname, body) => (method === 'GET' ? get(pathname) : post(pathname, body)),
  checkHealth: async () => ({ ok: true, version: 'local', bridge: 'researcher/v1' }),
};

module.exports = client;