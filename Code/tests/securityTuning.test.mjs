import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tuning = require('../services/security/auditTuning.js');
const { interpolationsAreSafe, certificateOnly, TYPE_DECL_RE, PUBLIC_PATH_RE } = tuning._internals;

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