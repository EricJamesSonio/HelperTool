import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../renderer/gitTool/gitWatcher.js', import.meta.url), 'utf8');
const { installGitWatcher } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

let panelOpen = true;
globalThis.document = {
  getElementById: () => ({ classList: { contains: () => panelOpen } }),
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

function setup() {
  panelOpen = true;
  const handler = {
    currentBranch: 'main',
    gitManager: { workingTreeFiles: [], stagedFiles: [] },
    _fileTimestamps: new Map(),
    statusCalls: 0,
    invalidated: 0,
    nextFiles: [],
    release: null,
    ipc: {
      watch(repo, callback) {
        this.emit = callback;
      },
      unwatch() {
        this.unwatched = true;
      },
    },
    async getStatus() {
      this.statusCalls += 1;
      this.gitManager.workingTreeFiles = this.nextFiles;
      return {};
    },
    getState: () => ({}),
    _invalidateViews() {
      this.invalidated += 1;
    },
    createCommit() {
      return new Promise((resolve) => {
        this.release = resolve;
      });
    },
    async commitAllGroups() {},
  };
  let updates = 0;
  installGitWatcher(handler);
  handler.startWatching('/repo', () => {
    updates += 1;
  });
  return { handler, updates: () => updates };
}

test('redraws only when the file list changes', async () => {
  const { handler, updates } = setup();
  handler.nextFiles = [{ file: 'a.js', status: 'M' }];
  handler.ipc.emit({ files: [{ file: 'a.js', modifiedAt: 1 }], refs: false });
  await settle();
  handler.ipc.emit({ files: [], refs: false });
  await settle();
  assert.equal(handler.statusCalls, 2);
  assert.equal(updates(), 1);
});

test('closed panel skips git status but still records changes', async () => {
  const { handler } = setup();
  panelOpen = false;
  handler.ipc.emit({ files: [{ file: 'a.js', modifiedAt: 5 }], refs: true });
  await settle();
  assert.equal(handler.statusCalls, 0);
  assert.equal(handler.invalidated, 1);
  assert.equal(handler._fileTimestamps.get('a.js'), 5);
});

test('watcher refresh waits until the commit finishes', async () => {
  const { handler } = setup();
  const commit = handler.createCommit('message');
  await settle();
  handler.ipc.emit({ files: [], refs: false });
  await settle();
  assert.equal(handler.statusCalls, 0);
  handler.release({ success: true });
  await commit;
  await settle();
  assert.equal(handler.statusCalls, 1);
});

test('stopWatching ignores later events', async () => {
  const { handler } = setup();
  handler.stopWatching();
  handler.ipc.emit({ files: [], refs: false });
  await settle();
  assert.equal(handler.ipc.unwatched, true);
  assert.equal(handler.statusCalls, 0);
});