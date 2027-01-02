import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createLocalClient } = require('../utils/localResearcherClient.js');

const CHAT_URL = 'https://claude.ai/chat/a';
const OTHER_URL = 'https://claude.ai/chat/other';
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
      listInstances: () => [
        { id: 'tab1', accountId: 'acc1', supported, url },
        { id: 'tab2', accountId: 'acc1', supported, url: 'https://claude.ai/chat/b' },
      ],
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
    store: {
      get: (id) => tickets.get(id),
      update: (id, patch) => Object.assign(tickets.get(id), patch),
    },
    postEvent: async (event) => events.push(event),
  });
  const start = (id, tabId = 'tab1') => {
    tickets.set(id, { id, tabId, state: 'queued' });
    return client.post('/jobs', { ticketId: id, accountId: 'acc1', prompt: 'do ' + id });
  };
  const resume = (id, conversationUrl = CHAT_URL) => client.post('/jobs/' + id + '/resume', {
    accountId: 'acc1',
    conversationUrl,
    round: 1,
  });
  return { client, start, resume, tickets, events, sent, opened, wc };
}

test('a ticket for an existing tab types into it without opening a new one', async () => {
  const f = fixture();
  assert.deepEqual(await f.start('t1'), { ok: true });
  await settle();
  assert.deepEqual(f.sent, ['do t1']);
  assert.equal(f.opened.length, 0);
  assert.equal(f.events.find((event) => event.kind === 'reply').text, 'reply');
});

test('a ticket sent by account opens a new chat and remembers its tab', async () => {
  const f = fixture();
  await f.start('t1', '');
  await settle();
  assert.deepEqual(f.opened, ['https://claude.ai/new']);
  assert.equal(f.tickets.get('t1').tabId, 'job1');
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
  await f.wc.loadURL(OTHER_URL);
  f.tickets.get('t1').state = 'sending_files';
  await f.client.post('/jobs/t1/next', { mode: 'send_retry', text: 'again' });
  await settle();
  assert.deepEqual(f.sent, ['do t1']);
  assert.match(f.events.find((event) => event.kind === 'failed').reason, /^tab_changed/);
});

test('a follow-up returns the ticket tab to its chat instead of opening another', async () => {
  const f = fixture();
  await f.start('t1');
  await settle();
  f.tickets.get('t1').state = 'awaiting_human_review';
  await f.wc.loadURL(OTHER_URL);
  assert.equal((await f.resume('t1')).ok, true);
  assert.equal(f.opened.length, 0);
  assert.equal(f.wc.getURL(), CHAT_URL);
});

test('a follow-up after a restart reuses the tab saved on the ticket', async () => {
  const f = fixture();
  f.tickets.set('t1', { id: 't1', tabId: 'tab1', state: 'awaiting_human_review' });
  assert.equal((await f.resume('t1')).ok, true);
  await f.client.post('/jobs/t1/next', { mode: 'send_followup', text: 'more' });
  await settle();
  assert.equal(f.opened.length, 0);
  assert.deepEqual(f.sent, ['more']);
});

test('a follow-up opens a tab only when no tab can be reused', async () => {
  const f = fixture();
  f.tickets.set('t1', { id: 't1', tabId: 'gone', state: 'awaiting_human_review' });
  assert.equal((await f.resume('t1', 'https://claude.ai/chat/closed')).ok, true);
  assert.deepEqual(f.opened, ['https://claude.ai/chat/closed']);
});