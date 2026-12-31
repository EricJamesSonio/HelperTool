import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('only core stylesheets stay blocking', async () => {
  const links = ['./styles/settings.css', './styles/git-tool.css'].map((href) => ({
    media: 'print',
    getAttribute: () => href,
  }));
  globalThis.document = { querySelectorAll: () => links };
  const source = await readFile(new URL('../renderer/app_manager/deferredCss.js', import.meta.url), 'utf8');
  await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
  assert.equal(links[0].media, 'print');
  assert.equal(links[1].media, 'not all');
});