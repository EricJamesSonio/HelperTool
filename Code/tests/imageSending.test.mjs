import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const page = require('../utils/claudePage.js');
const { createLocalClient } = require('../utils/localResearcherClient.js');

const IMAGE = { name: 'a.png', mimeType: 'image/png', size: 3, dataBase64: 'AAAA' };
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test('images are visible before the text is typed and send is confirmed', async () => {
  const calls = [];
  let thumbnails = 0;
  const wc = {
    isDestroyed: () => false,
    executeJavaScript: async (code) => {
      const name = /^\(function (\w+)/.exec(code)[1];
      calls.push(name);
      if (name === 'pageAttachImages') thumbnails += 1;
      if (name === 'pageAttachmentCount') return thumbnails;
      if (name === 'pageSnapshot') return { busy: false, draft: false };
      return true;
    },
  };
  await page.send(wc, 'hello', [IMAGE]);
  assert.deepEqual(calls, [
    'pageAttachmentCount',
    'pageAttachImages',
    'pageAttachmentCount',
    'pagePaste',
    'pageClickSend',
    'pageSnapshot',
  ]);
});

test('new tickets and follow-ups both forward their images', async () => {
  const attached = [];
  const client = createLocalClient({
    tabs: {
      listAccounts: () => [{ tabId: 'acc1' }],
      listInstances: () => [],
      openJobTab: () => 'job1',
      getJobContents: () => ({ getURL: () => 'https://claude.ai/chat/a' }),
      releaseJobTab: () => {},
    },
    page: {
      snapshot: async () => ({ text: '' }),
      waitForComposer: async () => {},
      send: async (_wc, _text, images) => attached.push(images),
      waitForReply: async () => 'reply',
    },
    store: { get: () => null },
    postEvent: async () => {},
  });
  const created = await client.post('/jobs', { ticketId: 't1', accountId: 'acc1', prompt: 'go', images: [IMAGE] });
  assert.equal(created.ok, true);
  await settle();
  await client.post('/jobs/t1/next', { mode: 'send_followup', text: 'more', images: [IMAGE] });
  await settle();
  assert.deepEqual(attached, [[IMAGE], [IMAGE]]);
});