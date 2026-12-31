import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Module = require('module');

const handlers = {};
const invalidated = [];
let emitFs = null;

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return { ipcMain: { handle: (name, fn) => { handlers[name] = fn; } } };
  }
  if (request.endsWith('gitService.js')) return { clearCache: () => {} };
  if (request.endsWith('prefetchService.js')) return { invalidate: (key) => invalidated.push(key) };
  if (request === 'fs' && parent && parent.filename.endsWith('gitWatch_ipc.js')) {
    return {
      watch: (_path, _options, callback) => {
        emitFs = callback;
        return { on: () => {}, close: () => {} };
      },
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

require('../ipc/gitWatch_ipc.js').register();

const wait = () => new Promise((resolve) => setTimeout(resolve, 450));

async function run(paths) {
  const sent = [];
  const sender = { isDestroyed: () => false, send: (_channel, payload) => sent.push(payload) };
  await handlers['git:watch']({ sender }, '/repo');
  for (const path of paths) emitFs('change', path);
  await wait();
  await handlers['git:unwatch']({}, '/repo');
  return sent;
}

test('batches file edits into one event', async () => {
  const sent = await run(['src\\a.js', 'src\\a.js', 'b.js']);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].files.map((f) => f.file).sort(), ['b.js', 'src/a.js']);
  assert.equal(sent[0].refs, false);
});

test('ignores dependency folders, git objects and lock files', async () => {
  const sent = await run(['node_modules/x/index.js', '.git/objects/ab/cd', '.git/index.lock']);
  assert.equal(sent.length, 0);
});

test('a ref change invalidates the branch cache', async () => {
  invalidated.length = 0;
  const sent = await run(['.git/refs/heads/main']);
  assert.equal(sent[0].refs, true);
  assert.deepEqual(invalidated, ['branches:/repo']);
});

test('staging refreshes without invalidating branches', async () => {
  invalidated.length = 0;
  const sent = await run(['.git/index']);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].refs, false);
  assert.equal(invalidated.length, 0);
});