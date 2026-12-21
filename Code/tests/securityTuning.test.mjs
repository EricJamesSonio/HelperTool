import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tuning = require('../services/security/auditTuning.js');
const fileScanner = require('../services/security/fileScanner.js');
const { interpolationsAreSafe, sqlConcatIsSafe, certificateOnly, TYPE_DECL_RE, PUBLIC_PATH_RE, isDevServer } =
  tuning._internals;

const BEGIN = '-----BEGIN ';

function makeRepo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-tune-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return root;
}

test('quoted identifiers and constants are safe SQL interpolations', () => {
  assert.equal(interpolationsAreSafe('await db.query(`DROP DATABASE ${quoteIdent(database)}`)'), true);
  assert.equal(interpolationsAreSafe('await tx.query(`DELETE FROM ${MIGRATIONS_TABLE} WHERE id = $1`, [id])'), true);
});

test('other interpolations are not treated as safe', () => {
  assert.equal(interpolationsAreSafe('db.query(`SELECT * FROM users WHERE id = ${userId}`)'), false);
  assert.equal(interpolationsAreSafe('db.query(`SELECT ${MIGRATIONS_TABLE} FROM t WHERE a = ${req.query.a}`)'), false);
  assert.equal(interpolationsAreSafe('db.query("SELECT 1")'), false);
});

test('constant SQL concatenation with array placeholders is recognised', () => {
  const lines = [
    "function list(filter) {",
    "  const where = [];",
    "  where.push('status = ?');",
    "  const tail = where.length ? ' WHERE ' + where.join(' AND ') : '';",
    "  return db.prepare('SELECT * FROM runs' + tail).all();",
    "}",
  ];
  const file = { rel: 'history-db.js', lines };
  const safe = { title: 'SQL text joined with + to other values', file: 'history-db.js', line: 5 };
  assert.equal(sqlConcatIsSafe({ corpus: [file] }, safe), true);
  const unsafeLines = lines.slice();
  unsafeLines[2] = '  where.push(req.query.status);';
  const unsafeFile = { rel: 'history-db.js', lines: unsafeLines };
  assert.equal(sqlConcatIsSafe({ corpus: [unsafeFile] }, safe), false);
  const direct = { title: 'SQL text joined with + to other values', file: 'x.js', line: 1 };
  assert.equal(
    sqlConcatIsSafe(
      { corpus: [{ rel: 'x.js', lines: ["db.prepare('SELECT * FROM t' + req.query.sort);"] }] },
      direct
    ),
    false
  );
});

test('browser profile directories are skipped', () => {
  const root = makeRepo({
    'src/app.js': 'export const ok = true;',
    'tools/console/data/app-profile/Default/Extensions/ext.js': 'Math.random();',
  });
  const out = fileScanner.scan(root);
  assert.ok(out.files.some((f) => f.rel === 'src/app.js'));
  assert.ok(!out.files.some((f) => f.rel.includes('app-profile')));
});

test('a certificate without a private key is detected', () => {
  const root = makeRepo({
    'backend/ca.pem': BEGIN + 'CERTIFICATE-----\nabc\n-----END CERTIFICATE-----\n',
    'backend/key.pem': BEGIN + 'PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n',
    'backend/id_rsa': 'not a pem extension',
  });
  assert.equal(certificateOnly({ repoPath: root }, 'backend/ca.pem'), true);
  assert.equal(certificateOnly({ repoPath: root }, 'backend/key.pem'), false);
  assert.equal(certificateOnly({ repoPath: root }, 'backend/id_rsa'), false);
  assert.equal(certificateOnly({ repoPath: root }, 'backend/missing.pem'), false);
});

test('type definitions and public status paths are recognised', () => {
  assert.equal(TYPE_DECL_RE.test('export type DatabaseSsl = false | { rejectUnauthorized: false }'), true);
  assert.equal(TYPE_DECL_RE.test('return { rejectUnauthorized: false }'), false);
  assert.equal(PUBLIC_PATH_RE.test('API endpoint answers without login: /api/health'), true);
  assert.equal(PUBLIC_PATH_RE.test('API endpoint answers without login: /api/v1/teams'), false);
});

test('dev-server detection uses page markers, crawl markers and internal endpoints', () => {
  const logs = [];
  assert.equal(
    isDevServer({
      net: { root: { body: '<script src="/@vite/client"></script>' } },
      say: (msg) => logs.push(msg),
    }),
    true
  );
  assert.ok(logs.some((msg) => /development server/.test(msg)));

  const crawlCtx = {
    net: { root: { body: '<html></html>' } },
    crawl: { devMarkers: ['__nextjs_source-map'], internalEndpoints: [] },
    say: () => {},
  };
  assert.equal(isDevServer(crawlCtx), true);

  const internalCtx = {
    net: { root: { body: '<html></html>' } },
    crawl: { devMarkers: [], internalEndpoints: [{ url: 'http://localhost:3000/_next/static/app.js' }] },
    say: () => {},
  };
  assert.equal(isDevServer(internalCtx), true);

  const cleanCtx = {
    net: { root: { body: '<html><body>Production</body></html>' } },
    crawl: { devMarkers: [], internalEndpoints: [] },
    say: () => {},
  };
  assert.equal(isDevServer(cleanCtx), false);
});

test('dev-server findings for CSP, source maps and the API server become review items', async () => {
  const tests = ['dyn-csp-quality', 'dyn-source-maps', 'dyn-api-server'].map((id) => ({
    id,
    run: async () => ({
      status: 'fail',
      findings: [{ severity: 'medium', confidence: 'confirmed', detail: 'weak setting' }],
    }),
  }));
  const helpers = {
    finding: (d) => Object.assign({ severity: 'medium', confidence: 'confirmed' }, d),
    outcome: (findings) => {
      if (!findings.length) return { status: 'pass', findings: [] };
      const allReview = findings.every((f) => f.confidence === 'review');
      return { status: allReview ? 'review' : 'fail', findings };
    },
    skip: (reason) => ({ status: 'skip', reason, findings: [] }),
    na: (reason) => ({ status: 'na', reason, findings: [] }),
    makeClient: () => null,
    errorSignatures: [],
  };
  tuning.apply(tests, helpers);
  const ctx = {
    net: { root: { body: '<html></html>' } },
    crawl: { devMarkers: ['__nextjs_source-map'], internalEndpoints: [] },
    say: () => {},
  };
  for (const test of tests.slice(0, 3)) {
    const out = await test.run(ctx);
    assert.equal(out.status, 'review', test.id);
    assert.equal(out.findings[0].confidence, 'review', test.id);
    assert.match(out.findings[0].detail, /development server/, test.id);
  }
});