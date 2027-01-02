import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createLocalClient } = require('../utils/localResearcherClient.js');

const CHAT_URL = 'https://claude.ai/chat/a';
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

function fixture({ snapshot = { busy: false, draft: false, text: 'old' }, supported = true } = {}) {
  const tickets = new Map();
  const events = [];
  const sent = [];
  const opened = [];
  let url = CHAT_URL;
  const wc = {
    getURL: () => url,
    loadURL: async (next) => {
      url = next;
    },
  };
  const client = createLocalClient({
    tabs: {
      listInstances: () => ['tab1', 'tab2'].map((id) => ({ id, accountId: 'acc1', supported })),
      listAccounts: () => [{ tabId: 'acc1' }],
      openJobTab: (_accountId, target) => {
        opened.push(target);
        return 'job' + opened.length;
      },
      getJobContents: () => wc,
      releaseJobTab: () => {},
    },
    page: {
      snapshot: async () => snapshot,
      waitForComposer: async () => {},
      send: async (_wc, text) => sent.push(text),
      waitForReply: async () => 'reply',
    },
    store: { get: (id) => tickets.get(id) },
    postEvent: async (event) => events.push(event),
  });
  const start = (id, tabId = 'tab1') => {
    tickets.set(id, { id, tabId, state: 'queued' });
    return client.post('/jobs', { ticketId: id, accountId: 'acc1', prompt: 'do ' + id });
  };
  return { client, start, tickets, events, sent, opened, wc };
}

test('a ticket for an existing tab types into it without opening a new one', async () => {
  const f = fixture();
  assert.deepEqual(await f.start('t1'), { ok: true });
  await settle();
  assert.deepEqual(f.sent, ['do t1']);
  assert.equal(f.opened.length, 0);
  assert.equal(f.events.find((event) => event.kind === 'reply').text, 'reply');
});

test('a ticket sent by account opens a new chat', async () => {
  const f = fixture();
  await f.start('t1', '');
  await settle();
  assert.deepEqual(f.opened, ['https://claude.ai/new']);
});

test('a busy tab or an unsent draft fails the ticket without sending', async () => {
  for (const [snapshot, reason] of [[{ busy: true, text: '' }, /^tab_busy/], [{ draft: true, text: '' }, /^tab_has_draft/]]) {
    const f = fixture({ snapshot });
    await f.start('t1');
    await settle();
    assert.equal(f.sent.length, 0);
    assert.match(f.events.find((event) => event.kind === 'failed').reason, reason);
  }
});

test('an unsupported or missing tab is rejected', async () => {
  assert.equal((await fixture({ supported: false }).start('t1')).reason, 'service_mismatch');
  assert.equal((await fixture().start('t1', 'gone')).reason, 'tab_missing');
});

test('each tab is locked on its own, not the whole account', async () => {
  const f = fixture();
  await f.start('t1');
  await settle();
  f.tickets.get('t1').state = 'reading_files';
  assert.equal((await f.start('t2')).reason, 'tab_busy');
  assert.equal((await f.start('t3', 'tab2')).ok, true);
  assert.equal((await f.start('t4', '')).ok, true);
  const instances = await f.client.get('/instances');
  assert.deepEqual(instances.map((item) => item.busy), [true, true]);
});

test('a tab is free again once its ticket waits for review', async () => {
  const f = fixture();
  await f.start('t1');
  await settle();
  f.tickets.get('t1').state = 'awaiting_human_review';
  assert.equal((await f.start('t2')).ok, true);
});

test('a later round never types into a different chat', async () => {
  const f = fixture();
  await f.start('t1');
  await settle();
  await f.wc.loadURL('https://claude.ai/chat/other');
  f.tickets.get('t1').state = 'sending_files';
  await f.client.post('/jobs/t1/next', { mode: 'send_retry', text: 'again' });
  await settle();
  assert.deepEqual(f.sent, ['do t1']);
  assert.match(f.events.find((event) => event.kind === 'failed').reason, /^tab_changed/);
});

test('a follow-up does not navigate a tab the user moved', async () => {
  const f = fixture();
  await f.start('t1');
  await settle();
  f.tickets.get('t1').state = 'awaiting_human_review';
  await f.wc.loadURL('https://claude.ai/chat/other');
  const result = await f.client.post('/jobs/t1/resume', { accountId: 'acc1', conversationUrl: CHAT_URL, round: 1 });
  assert.equal(result.ok, true);
  assert.deepEqual(f.opened, [CHAT_URL]);
  assert.equal(f.wc.getURL(), 'https://claude.ai/chat/other');
});