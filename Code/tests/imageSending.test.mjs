import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const page = require('../utils/claudePage.js');
const { createLocalClient } = require('../utils/localResearcherClient.js');

const IMAGE = { name: 'a.png', mimeType: 'image/png', size: 3, dataBase64: 'AAAA' };
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test('images are attached and visible before send is clicked', async () => {
  const calls = [];
  let thumbnails = 0;
  const wc = {
    isDestroyed: () => false,
    executeJavaScript: async (code) => {
      const name = /^\(function (\w+)/.exec(code)[1];
      calls.push(name);
      if (name === 'pagePasteImages') thumbnails += 1;
      return name === 'pageAttachmentCount' ? thumbnails : true;
    },
  };
  await page.send(wc, 'hello', [IMAGE]);
  assert.deepEqual(calls, [
    'pagePaste',
    'pageAttachmentCount',
    'pagePasteImages',
    'pageAttachmentCount',
    'pageClickSend',
  ]);
});

test('new tickets and follow-ups both forward their images', async () => {
  const attached = [];
  const client = createLocalClient({
    tabs: {
      listAccounts: () => [{ tabId: 'acc1' }],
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