'use strict';

const { ACTIVE_JOB_STATES } = require('./automationRecovery');

const NEW_CHAT_URL = 'https://claude.ai/new';

function httpError(status, reason) {
  const err = new Error(reason);
  err.status = status;
  err.body = { ok: false, reason };
  err.retryable = false;
  return err;
}

function chatPath(url) {
  try {
    return new URL(url).pathname.replace(/\/+$/, '');
  } catch (_) {
    return '';
  }
}

const imagesOf = (body) => (Array.isArray(body.images) ? body.images : []);

async function postToHelper(event) {
  const bridgeToken = require('./bridge-token');
  const port = bridgeToken.getPort('helper');
  const res = await fetch('http://127.0.0.1:' + port + '/event', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-local-token': bridgeToken.getToken() },
    body: JSON.stringify(event),
  });
  if (!res.ok) throw new Error('event_rejected_' + res.status);
}

function createLocalClient(deps = {}) {
  const jobs = new Map();
  const tabs = () => deps.tabs || require('../ipc/researcher_ipc.js');
  const page = deps.page || require('./claudePage');
  const store = deps.store || require('./ticketStore');
  const postEvent = deps.postEvent || postToHelper;

  function isBusy(job) {
    if (job.closed) return false;
    if (job.running) return true;
    const ticket = store.get(job.id);
    return !!ticket && ACTIVE_JOB_STATES.has(ticket.state);
  }

  function tabBusy(tabId, exceptId) {
    return [...jobs.values()].some((job) => job.tabId === tabId && job.id !== exceptId && isBusy(job));
  }

  function release(job) {
    if (!tabBusy(job.tabId, job.id)) tabs().releaseJobTab(job.tabId);
  }

  const emit = (job, event) => postEvent(Object.assign({ ticketId: job.id }, event));

  const emitState = (job, state, note) => emit(job, { kind: 'state', state, note, round: job.round });

  async function assertTabIsFree(job, wc) {
    if (job.chatPath && chatPath(wc.getURL()) !== job.chatPath) {
      throw new Error('tab_changed: that tab now shows a different chat');
    }
    const current = await page.snapshot(wc);
    if (current.busy) throw new Error('tab_busy: the AI is still replying in that tab');
    if (current.draft) throw new Error('tab_has_draft: clear the unsent text in that tab and send the ticket again');
  }

  async function runTurn(job, text, turn, { images, checkTab }) {
    const stopped = () => job.closed || job.turn !== turn;
    try {
      const wc = tabs().getJobContents(job.tabId);
      if (!wc) throw new Error('tab_missing');
      if (job.round === 0) await emitState(job, 'waking', 'opening the account tab');
      await page.waitForComposer(wc);
      if (stopped()) return;
      if (text !== null) {
        if (job.existingTab && checkTab) await assertTabIsFree(job, wc);
        job.lastText = (await page.snapshot(wc)).text;
        if (stopped()) return;
        if (images.length) await emitState(job, 'uploading_images', 'attaching ' + images.length + ' image(s)');
        else await emitState(job, 'prompting', 'typing into the AI chat');
        await page.send(wc, text, images);
      }
      await emitState(job, 'llm_working', 'waiting for the AI reply');
      const reply = await page.waitForReply(wc, job.lastText, stopped);
      if (reply === null || stopped()) return;
      job.lastText = reply;
      job.chatPath = chatPath(wc.getURL());
      job.round += 1;
      job.running = false;
      await emit(job, { kind: 'reply', text: reply, round: job.round, conversationUrl: wc.getURL() });
    } catch (err) {
      if (stopped()) return;
      job.running = false;
      job.closed = true;
      release(job);
      await emit(job, { kind: 'failed', reason: err.message, note: err.message })
        .catch((failure) => console.error('[LocalResearcher] could not report failure:', failure.message));
    }
  }

  function startTurn(job, text, { images = [], checkTab = true } = {}) {
    job.closed = false;
    job.running = true;
    job.turn += 1;
    const turn = job.turn;
    setImmediate(() => {
      runTurn(job, text, turn, { images, checkTab })
        .catch((err) => console.error('[LocalResearcher] turn failed:', err.message));
    });
  }

  async function askJob(job, body) {
    if (job.running || tabBusy(job.tabId, job.id)) return { ok: false, reason: 'tab_busy' };
    job.closed = false;
    job.running = true;
    job.asking = true;
    try {
      const wc = tabs().getJobContents(job.tabId);
      if (!wc) throw new Error('tab_missing');
      await page.waitForComposer(wc);
      await assertTabIsFree(job, wc);
      const before = (await page.snapshot(wc)).text;
      await page.send(wc, String(body.text || ''), imagesOf(body));
      const reply = await page.waitForReply(wc, before, () => job.closed);
      if (reply === null) return { ok: false, reason: 'question_cancelled' };
      job.lastText = reply;
      return { ok: true, answer: reply };
    } catch (err) {
      return { ok: false, reason: err.message };
    } finally {
      job.running = false;
      job.asking = false;
      release(job);
    }
  }

  function trackJob(id, accountId, tabId, existingTab) {
    const job = {
      id,
      accountId,
      tabId,
      existingTab,
      chatPath: '',
      round: 0,
      turn: 0,
      lastText: '',
      running: false,
      asking: false,
      closed: false,
    };
    jobs.set(id, job);
    return job;
  }

  function sendToTab(body, tabId) {
    const instance = tabs().listInstances().find((item) => item.id === tabId);
    if (!instance) return { ok: false, reason: 'tab_missing' };
    if (!instance.supported) return { ok: false, reason: 'service_mismatch' };
    if (tabBusy(tabId, body.ticketId)) return { ok: false, reason: 'tab_busy' };
    if (!tabs().getJobContents(tabId)) return { ok: false, reason: 'tab_missing' };
    const job = trackJob(body.ticketId, instance.accountId, tabId, true);
    startTurn(job, body.prompt, { images: imagesOf(body) });
    return { ok: true };
  }

  function createJob(body) {
    const ticket = store.get(body.ticketId);
    if (ticket && ticket.tabId) return sendToTab(body, ticket.tabId);
    const account = tabs().listAccounts().find((item) => item.tabId === body.accountId);
    if (!account) return { ok: false, reason: 'tab_missing' };
    const tabId = tabs().openJobTab(body.accountId, NEW_CHAT_URL);
    if (ticket) store.update(body.ticketId, { tabId });
    const job = trackJob(body.ticketId, body.accountId, tabId, false);
    startTurn(job, body.prompt, { images: imagesOf(body) });
    return { ok: true };
  }

  function resumeJob(id, body) {
    const url = body.conversationUrl;
    const previous = jobs.get(id);
    if (previous && previous.asking) return { ok: false, reason: 'question_pending' };
    const ticket = store.get(id);
    const ownId = (previous && previous.tabId) || (ticket && ticket.tabId) || '';
    const instances = tabs().listInstances().filter((item) => item.accountId === body.accountId);
    const own = instances.find((item) => item.id === ownId);
    const showsChat = (item) => !!url && !!item && chatPath(item.url) === chatPath(url);
    const target = showsChat(own) ? own : instances.find(showsChat) || own;

    if (!url && !(previous && target)) return { ok: false, reason: 'conversation_not_found' };
    if (target && tabBusy(target.id, id)) return { ok: false, reason: 'tab_busy' };

    const tabId = target ? target.id : tabs().openJobTab(body.accountId, url);
    const wc = tabs().getJobContents(tabId);
    if (!wc) return { ok: false, reason: 'tab_missing' };
    if (target && url && !showsChat(target)) wc.loadURL(url).catch(() => {});

    if (previous && previous.tabId !== tabId) {
      previous.closed = true;
      release(previous);
    }
    if (ticket) store.update(id, { tabId });
    const job = trackJob(id, body.accountId, tabId, true);
    job.round = Number(body.round) || 1;
    job.chatPath = url ? chatPath(url) : previous.chatPath;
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
    startTurn(job, text, { images: imagesOf(body) });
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
    if (route === '/accounts') return tabs().listAccounts();
    if (route === '/instances') {
      return tabs().listInstances().map((instance) => (
        Object.assign({}, instance, { busy: tabBusy(instance.id) })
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
    const match = /^\/jobs\/([^/]+)\/(next|resume|retry-prompt|cancel|question)$/.exec(route);
    if (!match) throw httpError(404, 'not_found');
    const id = decodeURIComponent(match[1]);
    if (match[2] === 'resume') return resumeJob(id, body);
    const job = jobs.get(id);
    if (!job) throw httpError(404, 'job_missing');
    if (match[2] === 'question') return askJob(job, body);
    if (match[2] === 'cancel') return cancelJob(job);
    if (match[2] === 'retry-prompt') {
      if (tabBusy(job.tabId, id)) return { ok: false, reason: 'tab_busy' };
      startTurn(job, String(body.prompt || ''), { checkTab: false });
      return { ok: true };
    }
    return nextStep(job, body);
  }

  return {
    get,
    post,
    request: (method, pathname, body) => (method === 'GET' ? get(pathname) : post(pathname, body)),
    checkHealth: async () => ({ ok: true, version: 'local', bridge: 'researcher/v1' }),
  };
}

module.exports = Object.assign(createLocalClient(), { createLocalClient });