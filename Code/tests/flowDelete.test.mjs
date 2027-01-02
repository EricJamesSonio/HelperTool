import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const flowDelete = require('../utils/flowDelete.js');
const flowHistory = require('../utils/flowHistory.js');

const OPEN = '<<' + '<START';
const CLOSE = '<<' + '<END';

const source = (rel) => fs.readFileSync(new URL(rel, import.meta.url), 'utf-8');
const asModule = (code) => 'data:text/javascript;base64,' + Buffer.from(code).toString('base64');

const reviewUrl = asModule(source('../renderer/flowTool/review.js'));
const { splitDeleteBlocks } = await import(asModule(source('../renderer/flowTool/deleteBlocks.js')));
const { isActive, entryKind } = await import(reviewUrl);
const { buildDeleteEntries } = await import(asModule(
  source('../renderer/flowTool/deleteReview.js').replace("'./review.js'", "'" + reviewUrl + "'")
));

function makeRepo(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'flow-delete-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return root;
}

const has = (root, rel) => fs.existsSync(path.join(root, rel));
const first = (root, rel) => flowDelete.preview(root, [rel]).items[0];

test('splits delete blocks from write blocks', () => {
  const text = ['a.js (Delete)', OPEN, CLOSE, 'b.js', OPEN, 'const b = 1;', CLOSE].join('\n');
  const out = splitDeleteBlocks(text);
  assert.deepEqual(out.deletes, ['a.js']);
  assert.equal(out.hasBlocks, true);
  assert.equal(out.rest.includes('a.js'), false);
  assert.equal(out.rest.includes('const b = 1;'), true);
});

test('accepts an inline delete header', () => {
  const out = splitDeleteBlocks(['src/a.js (Delete) ' + OPEN, CLOSE].join('\n'));
  assert.deepEqual(out.deletes, ['src/a.js']);
  assert.equal(out.hasBlocks, false);
});

test('rejects a delete block that has content', () => {
  const out = splitDeleteBlocks(['a.js (Delete)', OPEN, 'oops', CLOSE].join('\n'));
  assert.deepEqual(out.deletes, []);
  assert.deepEqual(out.rejected, ['a.js']);
});

test('ignores delete text inside a write block and unterminated blocks', () => {
  const inside = splitDeleteBlocks(['doc.md', OPEN, 'a.js (Delete)', OPEN, CLOSE].join('\n'));
  assert.deepEqual(inside.deletes, []);
  const cut = splitDeleteBlocks(['a.js (Delete)', OPEN].join('\n'));
  assert.deepEqual(cut.deletes, []);
});

test('refuses protected files and paths outside the repo', (t) => {
  const root = makeRepo(t, { '.env': 'A=1', '.env.example': 'A=', '.git/config': 'x', 'server.key': 'k' });
  for (const rel of ['.env', '.git/config', 'server.key', '../outside.txt']) {
    assert.equal(first(root, rel).refused, true, rel);
    assert.notEqual(flowDelete.removeFile(root, rel), '', rel);
  }
  assert.equal(has(root, '.env'), true);
  assert.equal(flowDelete.removeFile(root, '.env.example'), '');
});

test('does not delete through a linked folder that leaves the repo', (t) => {
  const outside = makeRepo(t, { 'secret.txt': 's' });
  const root = makeRepo(t, { 'keep.txt': 'k' });
  fs.symlinkSync(outside, path.join(root, 'link'), 'junction');
  assert.equal(first(root, 'link/secret.txt').refused, true);
  assert.notEqual(flowDelete.removeFile(root, 'link/secret.txt'), '');
  assert.equal(has(outside, 'secret.txt'), true);
});

test('resolves a partial path only when its first folder is not at the root', (t) => {
  const root = makeRepo(t, {
    'Code/renderer/x.js': '1',
    'Code/keep.js': '1',
    'other/Code/old.js': '1',
  });
  assert.equal(first(root, 'renderer/x.js').resolved, 'Code/renderer/x.js');
  const stale = first(root, 'Code/old.js');
  assert.equal(stale.resolved, 'Code/old.js');
  assert.equal(stale.exists, false);
});

test('reports several matches instead of picking one', (t) => {
  const root = makeRepo(t, { 'a/lib/x.js': '1', 'b/lib/x.js': '2' });
  const item = first(root, 'lib/x.js');
  assert.equal(item.exists, false);
  assert.equal(item.matches.length, 2);
});

test('a missing file cannot be selected', async (t) => {
  const root = makeRepo(t, { 'a.js': 'one\ntwo\n' });
  const entries = await buildDeleteEntries(root, ['a.js', 'gone.js'], async (b, r) => flowDelete.preview(b, r));
  assert.equal(entryKind(entries[0]), 'delete');
  assert.equal(isActive(entries[0]), true);
  assert.equal(entries[0].stats.del, 2);
  entries[1].skipped = false;
  assert.equal(entryKind(entries[1]), 'missing');
  assert.equal(isActive(entries[1]), false);
});

test('deletes a file and restores it from history', async (t) => {
  const text = '\uFEFFline one\r\nline two\r\n';
  const root = makeRepo(t, { 'src/a.js': text });
  const res = await flowHistory.applyWithHistory(root, [{ resolved: 'src/a.js', mode: 'delete' }], {});
  assert.deepEqual(res.deleted, ['src/a.js']);
  assert.equal(has(root, 'src/a.js'), false);
  const undo = flowHistory.revert(root, res.historyId, {});
  assert.deepEqual(undo.reverted, ['src/a.js']);
  assert.equal(fs.readFileSync(path.join(root, 'src/a.js'), 'utf-8'), text);
});

test('does not claim to restore a binary file', async (t) => {
  const root = makeRepo(t, { 'img.bin': Buffer.from([0xff, 0xfe, 0x00, 0x81]) });
  const res = await flowHistory.applyWithHistory(root, [{ resolved: 'img.bin', mode: 'delete' }], {});
  const undo = flowHistory.revert(root, res.historyId, {});
  assert.equal(undo.skipped.length, 1);
  assert.equal(has(root, 'img.bin'), false);
});