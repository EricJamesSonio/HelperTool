import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildPassivePrimer } = require('../utils/automationPrompt.js');

test('passive primer delegates formatting to the installed strict output skill', async () => {
  const primer = await buildPassivePrimer({
    repoName: 'StarterKit',
    repoPath: 'C:\\Users\\Windows 10\\Desktop\\Personal\\Tools\\StarterKit',
    repoToken: 'StarterKit',
  });

  assert.match(primer, /code-output-strict/);
  assert.match(primer, /repo=StarterKit/);
  assert.ok(primer.includes(
    'Repository root path: C:\\Users\\Windows 10\\Desktop\\Personal\\Tools\\StarterKit',
  ));
  assert.ok(primer.length < 1000);
});
