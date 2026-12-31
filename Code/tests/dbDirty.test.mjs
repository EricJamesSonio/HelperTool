import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Module = require('module');

let exportCount = 0;

class FakeDatabase {
  run(sql) {
    if (/^\s*ALTER/i.test(sql)) throw new Error('duplicate column');
  }
  exec(sql) {
    const match = sql.match(/IN \(([^)]*)\)/);
    return match ? [{ values: [[match[1].split(',').length]] }] : [];
  }
  export() {
    exportCount += 1;
    return new Uint8Array([1]);
  }
  close() {}
}

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === './sharedSqlJs') return { getSqlJs: async () => ({ Database: FakeDatabase }) };
  return originalLoad.call(this, request, parent, isMain);
};

async function bootExisting() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dbdirty-'));
  fs.mkdirSync(path.join(dir, 'symbol-index'));
  fs.writeFileSync(path.join(dir, 'symbol-index', 'index.db'), 'x');
  delete require.cache[require.resolve('../database/db.js')];
  const db = require('../database/db.js');
  exportCount = 0;
  await db.initDatabase({ getPath: () => dir });
  return db;
}

test('booting and reading does not rewrite the database', async () => {
  const db = await bootExisting();
  db.getDb().exec('SELECT 1');
  db.close();
  assert.equal(exportCount, 0);
});

test('a write is still saved on close', async () => {
  const db = await bootExisting();
  db.getDb().run('INSERT INTO boards VALUES (1)');
  db.close();
  assert.equal(exportCount, 1);
});