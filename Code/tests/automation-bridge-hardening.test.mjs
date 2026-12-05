import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createAutomationHandler } = require('../utils/automation-handler.js');
const { createAutomationRecovery } = require('../utils/automationRecovery.js');
const bridgeClient = require('../utils/bridgeClient.js');

function makeTicket(patch = {}) {
  return Object.assign({
    id: 'tkt_h',
    repoPath: '',
    repoName: 'sample',
    title: 'Hardening',
    prompt: 'Do it',
    accountId: 'a',
    state: 'queued',
    round: 0,
    sentFiles: [],
    appliedFiles: [],
    failedFiles: [],
    error: '',
    log: [],
    events: [],
    timeline: [],
    processedEventIds: [],
  }, patch);
}

function makeStore(ticket) {
  return {
    get: () => ticket,
    list: () => [ticket],
    update: (_id, patch) => Object.assign(ticket, patch),
    transition: (_id, from, to, note) => {
      if (ticket.state !== from) return false;
      ticket.events.push({ from, to, note });
      ticket.state = to;
      return true;
    },
    log: (_id, level, msg) => ticket.log.push({ level, msg }),
    addTimeline: (_id, event) => ticket.timeline.push(event),
    recordProcessedEvent: (_id, eventId) => {
      if (ticket.processedEventIds.includes(eventId)) return false;
      ticket.processedEventIds.push(eventId);
      return true;
    },
  };
}

function makeHandler(ticket, client) {
  return createAutomationHandler({
    ticketStore: makeStore(ticket),
    bridgeClient: client,
    docignoreUtils: { getIgnoreRules: async () => [], isIgnored: () => false },
    fileOps: { getFolderTree: async () => [] },
    fileSeeder: {},
    flowHistory: {},
    send: () => {},
  });
}

function stateEvent(seq, to) {
  return {
    ticketId: 'tkt_h', jobId: 'job_1', seq, eventId: 'job_1:' + seq, kind: 'state', to, round: 0,
  };
}

test('a sequence gap fetches the missing events and replays them in order', async () => {
  const ticket = makeTicket();
  const events = [stateEvent(1, 'waking'), stateEvent(2, 'ready'), stateEvent(3, 'prompting')];
  const requested = [];
  const client = {
    post: async () => ({ ok: true }),
    get: async (route) => {
      requested.push(route);
      return { ok: true, lastSeq: 3, events };
    },
  };
  const handler = makeHandler(ticket, client);
  const result = await handler.handleEvent(events[2]);
  assert.deepEqual(requested, ['/jobs/tkt_h/events?after=0']);
  assert.equal(ticket.state, 'prompting');
  assert.equal(ticket.lastEventSeq, 3);
  assert.deepEqual(ticket.processedEventIds, ['job_1:1', 'job_1:2', 'job_1:3']);
  assert.equal(result.duplicate, true);
});

test('in-order events do not trigger a resync and duplicates are ignored', async () => {
  const ticket = makeTicket();
  const client = {
    post: async () => ({ ok: true }),
    get: async () => { throw new Error('resync must not run'); },
  };
  const handler = makeHandler(ticket, client);
  await handler.handleEvent(stateEvent(1, 'waking'));
  await handler.handleEvent(stateEvent(2, 'ready'));
  const again = await handler.handleEvent(stateEvent(2, 'ready'));
  assert.equal(again.duplicate, true);
  assert.equal(ticket.lastEventSeq, 2);
  assert.equal(ticket.state, 'ready');
});

test('a diagnostic event is recorded without changing the ticket state', async () => {
  const ticket = makeTicket({ state: 'prompting' });
  const handler = makeHandler(ticket, { post: async () => ({ ok: true }) });
  await handler.handleEvent({
    ticketId: 'tkt_h',
    kind: 'diagnostic',
    eventId: 'job_1:9',
    code: 'post_send_text_missing',
    detail: 'image only',
  });
  assert.equal(ticket.state, 'prompting');
  assert.equal(ticket.imagePromptRecoveryCount, 1);
  assert.ok(ticket.timeline.some((entry) => entry.title === 'Researcher diagnostic: post_send_text_missing'));
});

test('an application error is not retried but retryable true is', async () => {
  let finalCalls = 0;
  const final = bridgeClient.createClient({
    getPort: () => 5123,
    getToken: () => 'token',
    sleep: async () => {},
    retries: 3,
    fetch: async () => {
      finalCalls += 1;
      return { ok: false, status: 500, text: async () => '{"ok":false,"reason":"job_closed"}' };
    },
  });
  await assert.rejects(() => final.post('/jobs/x/events', {}));
  assert.equal(finalCalls, 1);

  let retryCalls = 0;
  const retrying = bridgeClient.createClient({
    getPort: () => 5123,
    getToken: () => 'token',
    sleep: async () => {},
    retries: 3,
    fetch: async () => {
      retryCalls += 1;
      return retryCalls === 1
        ? { ok: false, status: 500, text: async () => '{"ok":false,"reason":"busy","retryable":true}' }
        : { ok: true, status: 200, text: async () => '{"ok":true}' };
    },
  });
  assert.deepEqual(await retrying.post('/jobs/x/events', {}), { ok: true });
  assert.equal(retryCalls, 2);
});

test('health check reports not running and version mismatch', async () => {
  const good = bridgeClient.createClient({
    getPort: () => 5123,
    getToken: () => 'token',
    sleep: async () => {},
    fetch: async () => ({ ok: true, status: 200, text: async () => '{"ok":true,"version":"1","bridge":"researcher/v1"}' }),
  });
  assert.equal((await good.checkHealth()).ok, true);

  const mismatch = bridgeClient.createClient({
    getPort: () => 5123,
    getToken: () => 'token',
    sleep: async () => {},
    fetch: async () => ({ ok: true, status: 200, text: async () => '{"ok":true,"version":"9","bridge":"researcher/v0"}' }),
  });
  const mismatched = await mismatch.checkHealth();
  assert.equal(mismatched.ok, false);
  assert.equal(mismatched.reason, 'version_mismatch');

  const down = bridgeClient.createClient({ getPort: () => 0, getToken: () => 'token', sleep: async () => {} });
  const missing = await down.checkHealth();
  assert.equal(missing.reason, 'researcher_not_running');
});

test('reconcile fails tickets whose Researcher job disappeared and keeps live ones', async () => {
  const gone = makeTicket({ state: 'llm_working' });
  const missing = new Error('404');
  missing.status = 404;
  missing.body = { ok: false, reason: 'job_missing' };
  const goneRecovery = createAutomationRecovery({
    store: makeStore(gone),
    client: { get: async () => { throw missing; }, checkHealth: async () => ({ ok: true }) },
    publish: () => {},
    replay: async () => ({ ok: true }),
  });
  const summary = await goneRecovery.reconcileTickets();
  assert.equal(summary.failed, 1);
  assert.equal(gone.state, 'failed');
  assert.match(gone.error, /researcher_job_missing/);

  const live = makeTicket({ state: 'llm_working' });
  const replayed = [];
  const liveRecovery = createAutomationRecovery({
    store: makeStore(live),
    client: {
      get: async (route) => (route.includes('/events')
        ? { ok: true, lastSeq: 1, events: [stateEvent(1, 'prompting')] }
        : { ok: true, state: 'llm_working' }),
      checkHealth: async () => ({ ok: true }),
    },
    publish: () => {},
    replay: async (event) => { replayed.push(event.eventId); return { ok: true }; },
  });
  const liveSummary = await liveRecovery.reconcileTickets();
  assert.equal(liveSummary.adopted, 1);
  assert.deepEqual(replayed, ['job_1:1']);
  assert.equal(live.state, 'llm_working');
});

test('reconcile leaves tickets alone while the Researcher is not running', async () => {
  const ticket = makeTicket({ state: 'llm_working' });
  const recovery = createAutomationRecovery({
    store: makeStore(ticket),
    client: {
      get: async () => { throw new Error('must not be called'); },
      checkHealth: async () => ({ ok: false, reason: 'researcher_not_running' }),
    },
    publish: () => {},
    replay: async () => ({ ok: true }),
  });
  const summary = await recovery.reconcileTickets();
  assert.equal(summary.skipped, 1);
  assert.equal(ticket.state, 'llm_working');
});

test('create reconcile adopts an existing job and reports a missing one', async () => {
  const ticket = makeTicket();
  const found = createAutomationRecovery({
    store: makeStore(ticket),
    client: { get: async () => ({ ok: true, state: 'queued' }) },
    publish: () => {},
  });
  assert.equal((await found.reconcileCreate('tkt_h')).adopted, true);

  const missingError = new Error('404');
  missingError.status = 404;
  missingError.body = { ok: false, reason: 'job_missing' };
  const absent = createAutomationRecovery({
    store: makeStore(ticket),
    client: { get: async () => { throw missingError; } },
    publish: () => {},
  });
  assert.deepEqual(await absent.reconcileCreate('tkt_h'), { ok: false, reason: 'job_missing' });
});