const { ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');

const DB_EXT = new Set(['db', 'db3', 'sqlite', 'sqlite3']);
const MAGIC = 'SQLite format 3\u0000';
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.next', 'dist', 'build', 'coverage', '.cache', '__pycache__',
  'vendor', '.venv', 'venv', 'target', '.gradle', '.idea', '.turbo', '.nuxt',
]);
const PAGE_MAX = 500;
const QUERY_CAP = 1000;
const DETECT_TTL = 30000;
const DETECT_DEPTH = 7;
const DETECT_VISIT = 30000;
const detectCache = new Map();
let registered = false;

function qi(name) {
  return '"' + String(name).replace(/"/g, '""') + '"';
}

function cell(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'bigint') return v.toString();
  if (v instanceof Uint8Array) {
    return { blob: v.length, hex: Buffer.from(v.subarray(0, 24)).toString('hex') };
  }
  return v;
}

async function checkFile(file) {
  if (typeof file !== 'string' || !file || !path.isAbsolute(file)) throw new Error('Invalid path');
  const st = await fs.promises.stat(file);
  if (!st.isFile()) throw new Error('Not a file');
  const fh = await fs.promises.open(file, 'r');
  try {
    const buf = Buffer.alloc(16);
    const res = await fh.read(buf, 0, 16, 0);
    if (res.bytesRead < 16 || buf.toString('latin1') !== MAGIC) {
      throw new Error('This file is not a SQLite database');
    }
  } finally {
    await fh.close();
  }
  return st;
}

function openDb(file) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA query_only = 1');
  } catch (_) {
    /* the connection is read-only already */
  }
  return db;
}

async function withDb(file, fn) {
  const st = await checkFile(file);
  const db = openDb(file);
  try {
    return fn(db, st);
  } finally {
    try {
      db.close();
    } catch (_) {
      /* already closed */
    }
  }
}

function tableRow(db, name) {
  if (typeof name !== 'string' || !name) throw new Error('No table selected');
  const row = db.prepare("SELECT type, name, sql FROM sqlite_master WHERE name = ? AND type IN ('table','view')").get(name);
  if (!row) throw new Error('Unknown table: ' + name);
  return row;
}

function handle(channel, fn) {
  ipcMain.handle(channel, async (_event, payload) => {
    try {
      const out = await fn(payload || {});
      return Object.assign({ success: true }, out);
    } catch (err) {
      return { success: false, error: err && err.message ? err.message : String(err) };
    }
  });
}

async function detectDb(root) {
  const hit = detectCache.get(root);
  if (hit && Date.now() - hit.at < DETECT_TTL) return hit.val;
  const found = [];
  let visited = 0;
  const queue = [[root, 0]];
  while (queue.length && found.length < 5 && visited < DETECT_VISIT) {
    const [dir, depth] = queue.shift();
    let dirents;
    try {
      dirents = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (_) {
      continue;
    }
    for (const d of dirents) {
      visited++;
      const full = path.join(dir, d.name);
      if (d.isDirectory()) {
        if (depth < DETECT_DEPTH && !SKIP_DIRS.has(d.name.toLowerCase())) queue.push([full, depth + 1]);
        continue;
      }
      if (!d.isFile()) continue;
      const dot = d.name.lastIndexOf('.');
      if (dot < 0 || !DB_EXT.has(d.name.slice(dot + 1).toLowerCase())) continue;
      try {
        await checkFile(full);
        found.push(path.relative(root, full).split(path.sep).join('/'));
      } catch (_) {
        /* not a SQLite file */
      }
      if (found.length >= 5) break;
    }
  }
  const val = { found: found[0] || null, list: found };
  detectCache.delete(root);
  detectCache.set(root, { at: Date.now(), val });
  if (detectCache.size > 8) detectCache.delete(detectCache.keys().next().value);
  return val;
}

function register() {
  if (registered) return;
  registered = true;

  handle('ideDb:detect', async (p) => {
    if (typeof p.root !== 'string' || !p.root) throw new Error('No folder opened');
    return detectDb(p.root);
  });

  handle('ideDb:open', async (p) => {
    return withDb(p.file, (db, st) => {
      const objs = db
        .prepare("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")
        .all();
      const tables = [];
      const others = [];
      for (const o of objs) {
        if (o.type === 'table' || o.type === 'view') {
          let rows = null;
          try {
            rows = Number(db.prepare('SELECT COUNT(*) AS n FROM ' + qi(o.name)).get().n);
          } catch (_) {
            rows = null;
          }
          tables.push({ name: o.name, type: o.type, rows });
        } else {
          others.push({ type: o.type, name: o.name, table: o.tbl_name });
        }
      }
      let journal = '';
      try {
        const j = db.prepare('PRAGMA journal_mode').get();
        journal = j ? String(Object.values(j)[0]) : '';
      } catch (_) {
        journal = '';
      }
      return { size: st.size, tables, others, journal };
    });
  });

  handle('ideDb:schema', async (p) => {
    return withDb(p.file, (db) => {
      const row = tableRow(db, p.table);
      const columns = db.prepare('PRAGMA table_info(' + qi(row.name) + ')').all().map((c) => ({
        name: c.name,
        type: c.type,
        notnull: !!c.notnull,
        pk: Number(c.pk) || 0,
        dflt: c.dflt_value === null || c.dflt_value === undefined ? null : String(c.dflt_value),
      }));
      let fks = [];
      let indexes = [];
      if (row.type === 'table') {
        try {
          fks = db.prepare('PRAGMA foreign_key_list(' + qi(row.name) + ')').all().map((f) => ({
            from: f.from,
            table: f.table,
            to: f.to,
          }));
        } catch (_) {
          fks = [];
        }
        try {
          indexes = db
            .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? ORDER BY name")
            .all(row.name)
            .map((i) => ({ name: i.name, sql: i.sql || '(created automatically)' }));
        } catch (_) {
          indexes = [];
        }
      }
      return { kind: row.type, sql: row.sql || '', columns, fks, indexes };
    });
  });

  handle('ideDb:rows', async (p) => {
    return withDb(p.file, (db) => {
      const row = tableRow(db, p.table);
      const cols = db.prepare('PRAGMA table_info(' + qi(row.name) + ')').all();
      const names = cols.map((c) => c.name);
      const types = cols.map((c) => c.type || '');
      const limit = Math.min(PAGE_MAX, Math.max(10, parseInt(p.limit, 10) || 100));
      const page = Math.max(0, parseInt(p.page, 10) || 0);
      const params = [];
      let where = '';
      const q = typeof p.q === 'string' ? p.q.trim().slice(0, 200) : '';
      if (q && names.length) {
        const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
        const use = names.slice(0, 60);
        where = ' WHERE ' + use.map((n) => 'CAST(' + qi(n) + " AS TEXT) LIKE ? ESCAPE '\\'").join(' OR ');
        for (let i = 0; i < use.length; i++) params.push(like);
      }
      let order = '';
      if (typeof p.order === 'string' && names.indexOf(p.order) !== -1) {
        order = ' ORDER BY ' + qi(p.order) + (p.dir === 'desc' ? ' DESC' : ' ASC');
      }
      const total = Number(db.prepare('SELECT COUNT(*) AS n FROM ' + qi(row.name) + where).get(...params).n);
      const list = db
        .prepare('SELECT * FROM ' + qi(row.name) + where + order + ' LIMIT ? OFFSET ?')
        .all(...params, limit, page * limit);
      const rows = list.map((r) => names.map((n) => cell(r[n])));
      return { columns: names, types, rows, total, page, limit };
    });
  });

  handle('ideDb:query', async (p) => {
    const sql = typeof p.sql === 'string' ? p.sql : '';
    if (!sql.trim()) throw new Error('Type a query first');
    if (sql.length > 20000) throw new Error('The query is too long');
    const head = sql.replace(/^(?:\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/, '');
    let kind = '';
    if (/^(select|with|values)\b/i.test(head)) kind = 'select';
    else if (/^(pragma|explain)\b/i.test(head)) kind = 'other';
    if (!kind) throw new Error('Only read-only statements (SELECT, WITH, PRAGMA, EXPLAIN) can run here');
    const body = head.replace(/[;\s]+$/, '');
    return withDb(p.file, (db) => {
      const stmt = kind === 'select'
        ? db.prepare('SELECT * FROM (' + body + '\n) LIMIT ' + (QUERY_CAP + 1))
        : db.prepare(body);
      const t0 = Date.now();
      let list = stmt.all();
      const ms = Date.now() - t0;
      let truncated = false;
      if (list.length > QUERY_CAP) {
        list = list.slice(0, QUERY_CAP);
        truncated = true;
      }
      let columns = list.length ? Object.keys(list[0]) : [];
      if (!columns.length && typeof stmt.columns === 'function') {
        try {
          columns = stmt.columns().map((c) => c.name);
        } catch (_) {
          columns = [];
        }
      }
      const rows = list.map((r) => columns.map((n) => cell(r[n])));
      return { columns, rows, truncated, ms };
    });
  });
}

module.exports = { register };