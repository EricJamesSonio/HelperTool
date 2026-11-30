import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { mkTmp, rmRf } from './helpers.mjs';

const require = createRequire(import.meta.url);
const manifest = require('../services/consoleManifest.js');

const made = [];

after(() => {
  for (const dir of made) rmRf(dir);
});

function repo(files) {
  const dir = mkTmp();
  made.push(dir);
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(dir, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return dir;
}

describe('consoleManifest - detected npm scripts', () => {
  const dir = repo({
    'package.json': {
      scripts: {
        build: 'tsc',
        start: 'node .',
        dev: 'vite',
        test: 'jest',
        lint: 'eslint .',
        prebuild: 'echo before',
        'seed:dev': 'node seed.js',
        'db:reset': 'node reset.js',
        migrate: 'prisma migrate dev',
        'migrate:production': 'APP_ENV=production prisma migrate deploy',
      },
      devDependencies: { jest: '^29.0.0' },
    },
  });
  const view = manifest.describe(dir);
  const byTitle = Object.fromEntries(view.items.map((i) => [i.title, i]));

  it('reports the detected source and trusts it', () => {
    assert.equal(view.source, 'detected');
    assert.equal(view.trusted, true);
  });

  it('skips the test script and hook scripts', () => {
    for (const name of ['test', 'prebuild']) {
      assert.equal(byTitle[name], undefined, name + ' should not be listed');
    }
  });

  it('lists long-running scripts under Dev servers', () => {
    assert.equal(byTitle.start.section, 'Dev servers');
    assert.equal(byTitle.dev.section, 'Dev servers');
  });

  it('classifies scripts by name', () => {
    assert.equal(byTitle.build.id, 'pkg:.:build');
    assert.equal(byTitle.build.page, 'scripts');
    assert.equal(byTitle.build.risk, 'readonly');
    assert.equal(byTitle.lint.risk, 'readonly');
    assert.equal(byTitle['seed:dev'].page, 'seeds');
    assert.equal(byTitle['db:reset'].page, 'database');
    assert.equal(byTitle['db:reset'].risk, 'destructive');
  });

  it('shows a production script as its own action', () => {
    const local = byTitle.migrate;
    const prod = byTitle['migrate:production'];
    assert.equal(local.page, 'database');
    assert.equal(local.needsDb, true);
    assert.ok(local.targets.local);
    assert.equal(local.targets.production, undefined);
    assert.equal(local.targets.local.appEnv, 'development');
    assert.equal(local.targets.local.missing, false);
    assert.ok(prod);
    assert.equal(prod.targets.local, undefined);
    assert.equal(prod.targets.production.appEnv, 'production');
  });
});

describe('consoleManifest - every script is its own action', () => {
  const dir = repo({
    'package.json': {
      scripts: {
        'db:deploy:local': 'node scripts/db.js local deploy',
        'db:deploy:prod': 'node scripts/db.js prod deploy',
        'db:reset:full': 'node reset-full.js',
        'db:reset:full:prod': 'node reset-full.js --prod',
        'db:status': 'node status.js',
        'db:status:local': 'node status-local.js',
        'db:fresh': 'prisma migrate reset --force',
      },
    },
  });
  const view = manifest.describe(dir);
  const byTitle = Object.fromEntries(view.items.map((i) => [i.title, i]));

  it('lists a :local script and a :prod script separately', () => {
    assert.equal(byTitle['db:deploy:local'].targets.local.display, 'npm run db:deploy:local');
    assert.equal(byTitle['db:deploy:prod'].targets.production.display, 'npm run db:deploy:prod');
    assert.equal(byTitle['db:deploy:prod'].targets.production.appEnv, 'production');
  });

  it('keeps a plain script and its :prod script apart', () => {
    assert.equal(byTitle['db:reset:full'].risk, 'destructive');
    assert.equal(byTitle['db:reset:full'].targets.local.display, 'npm run db:reset:full');
    assert.equal(byTitle['db:reset:full:prod'].targets.production.display, 'npm run db:reset:full:prod');
  });

  it('lists a plain script and a :local script apart', () => {
    assert.equal(byTitle['db:status'].targets.local.display, 'npm run db:status');
    assert.equal(byTitle['db:status:local'].targets.local.display, 'npm run db:status:local');
  });

  it('marks a fresh database script as deleting data', () => {
    assert.equal(byTitle['db:fresh'].page, 'database');
    assert.equal(byTitle['db:fresh'].risk, 'destructive');
  });
});

describe('consoleManifest - environment hints inside scripts', () => {
  const dir = repo({
    'package.json': {
      scripts: {
        'seed:platform': 'node scripts/with-env.js local --prisma -- ts-node seed.ts',
        'seed:platform:prod': 'node scripts/with-env.js prod --prisma -- ts-node seed.ts',
        'db:seed:prod': 'tsx --env-file=.env.prod prisma/seed-couple.ts',
      },
    },
  });
  const view = manifest.describe(dir);
  const byTitle = Object.fromEntries(view.items.map((i) => [i.title, i]));

  it('reads the environment from a with-env loader', () => {
    assert.equal(byTitle['seed:platform'].page, 'seeds');
    assert.equal(byTitle['seed:platform'].targets.local.appEnv, 'development');
    assert.equal(byTitle['seed:platform:prod'].targets.production.appEnv, 'production');
  });

  it('reads the environment from an --env-file flag', () => {
    assert.equal(byTitle['db:seed:prod'].page, 'seeds');
    assert.equal(byTitle['db:seed:prod'].targets.production.appEnv, 'production');
  });
});

describe('consoleManifest - package manager', () => {
  it('uses pnpm when the repository has a pnpm lockfile', () => {
    const dir = repo({
      'package.json': { scripts: { build: 'tsc' } },
      'pnpm-lock.yaml': 'lockfileVersion: 9',
    });
    const view = manifest.describe(dir);
    const item = view.items.find((i) => i.title === 'build');
    assert.equal(item.targets.local.display, 'pnpm run build');
  });
});

describe('consoleManifest - other languages', () => {
  it('splits a Laravel command into a local and a production action', () => {
    const dir = repo({ artisan: '', 'composer.json': { name: 'demo/app' } });
    const view = manifest.describe(dir);
    const byTitle = Object.fromEntries(view.items.map((i) => [i.title, i]));
    assert.ok(byTitle.migrate);
    assert.equal(byTitle.migrate.targets.production, undefined);
    assert.ok(byTitle['migrate (production)']);
    assert.equal(byTitle['migrate (production)'].targets.local, undefined);
    assert.ok(byTitle['migrate (production)'].targets.production.display.includes('--env=production'));
  });

  it('lists Go commands', () => {
    const dir = repo({ 'go.mod': 'module demo' });
    const view = manifest.describe(dir);
    assert.ok(view.items.some((i) => i.title === 'build'));
    assert.ok(view.items.some((i) => i.title === 'vet'));
  });
});

describe('consoleManifest - empty and test suites', () => {
  it('returns nothing for an empty folder', () => {
    const dir = repo({ 'readme.txt': 'hello' });
    const view = manifest.describe(dir);
    assert.deepEqual(view.items, []);
    assert.deepEqual(view.suites, []);
  });

  it('detects a jest suite and counts its test files', () => {
    const dir = repo({
      'package.json': { scripts: { test: 'jest' }, devDependencies: { jest: '^29.0.0' } },
      'src/a.test.js': 'test("a", () => {});',
    });
    const view = manifest.describe(dir);
    assert.equal(view.suites.length, 1);
    assert.equal(view.suites[0].runner, 'jest');
    assert.equal(view.suites[0].files, 1);
  });
});

describe('consoleManifest - no manifest file', () => {
  it('ignores a .helper/console.json and lists the detected scripts', () => {
    const dir = repo({
      'package.json': { scripts: { build: 'tsc' } },
      '.helper/console.json': {
        actions: [{ id: 'x', title: 'X', page: 'scripts', targets: { local: { script: 'build' } } }],
      },
    });
    const view = manifest.describe(dir);
    assert.equal(view.source, 'detected');
    assert.equal(view.trusted, true);
    assert.ok(view.items.some((i) => i.title === 'build'));
    assert.equal(view.items.some((i) => i.title === 'X'), false);
  });
});