import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { planLaunch, ownedCandidates, isItemRunning } = require('../services/security/appLauncher.js');

function makeRepo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-launch-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return root;
}

function pkg(scripts) {
  return JSON.stringify({ name: 'x', scripts });
}

test('starts the frontend and backend folders when the root has no script', () => {
  const root = makeRepo({
    'frontend/package.json': pkg({ dev: 'vite', test: 'vitest' }),
    'backend/package.json': pkg({ dev: 'nodemon src/index.js', test: 'jest' }),
  });
  const roots = [root, path.join(root, 'frontend'), path.join(root, 'backend')];
  const plan = planLaunch(root, roots);
  assert.equal(plan.items.length, 2);
  const front = plan.items.find((item) => item.rel === 'frontend');
  const back = plan.items.find((item) => item.rel === 'backend');
  assert.equal(front.kind, 'frontend');
  assert.equal(front.command, 'npm run dev');
  assert.equal(back.kind, 'backend');
});

test('uses only the root script when it starts every folder', () => {
  const root = makeRepo({
    'package.json': pkg({ dev: 'concurrently "npm run dev --prefix frontend" "npm run dev --prefix backend"' }),
    'frontend/package.json': pkg({ dev: 'vite' }),
    'backend/package.json': pkg({ dev: 'nodemon index.js' }),
  });
  const roots = [root, path.join(root, 'frontend'), path.join(root, 'backend')];
  const plan = planLaunch(root, roots);
  assert.equal(plan.items.length, 1);
  assert.equal(plan.items[0].rel, '');
});

test('ignores electron and test scripts', () => {
  const root = makeRepo({
    'package.json': pkg({ start: 'electron .', test: 'jest' }),
  });
  const plan = planLaunch(root, [root]);
  assert.equal(plan.items.length, 0);
});

test('prefers pnpm when a pnpm lockfile exists', () => {
  const root = makeRepo({
    'pnpm-lock.yaml': '',
    'web/package.json': pkg({ dev: 'next dev' }),
  });
  const plan = planLaunch(root, [root, path.join(root, 'web')]);
  assert.equal(plan.items[0].command, 'pnpm run dev');
});

const front = { rel: 'frontend', kind: 'frontend' };
const back = { rel: 'backend', kind: 'backend' };
const candidates = [
  {
    url: 'http://localhost:4000',
    kind: 'backend',
    local: true,
    reachable: true,
    sources: ['backend/.env (PORT)', 'frontend/.env (VITE_API_URL)'],
  },
  {
    url: 'http://localhost:5173',
    kind: 'frontend',
    local: true,
    reachable: false,
    sources: ['default port of react'],
  },
];

test('a running backend does not make the frontend count as running', () => {
  assert.equal(isItemRunning(front, candidates, true), false);
  assert.equal(isItemRunning(back, candidates, true), true);
});

test('the frontend owns its default port and never the backend url', () => {
  const urls = ownedCandidates(front, candidates).map((c) => c.url);
  assert.deepEqual(urls, ['http://localhost:5173']);
});