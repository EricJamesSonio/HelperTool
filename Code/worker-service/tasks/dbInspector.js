const fs = require('fs');
const { getSqlJs } = require('../workerSqlJs');

function wrapSqlJsDb(sqlJsDb) {
  return {
    prepare(sql) {
      const stmt = sqlJsDb.prepare(sql);
      let _cols = null;
      return {
        columns() {
          if (!_cols) _cols = stmt.getColumnNames().map(n => ({ name: n }));
          return _cols;
        },
        all() {
          this.columns();
          const rows = [];
          while (stmt.step()) rows.push(stmt.getAsObject());
          stmt.free();
          return rows;
        },
        get() {
          this.columns();
          const has = stmt.step();
          const row = has ? stmt.getAsObject() : undefined;
          stmt.free();
          return row;
        },
        free() { stmt.free(); },
      };
    },
    close() { sqlJsDb.close(); },
  };
}

// ── Connection functions ──

async function connectPostgres(conn) {
  const { Client } = require('pg');
  const client = new Client({
    host: conn.host || 'localhost',
    port: conn.port || 5432,
    database: conn.database || undefined,
    user: conn.username,
    password: conn.password,
    ssl: conn.ssl || false,
    connectionTimeoutMillis: conn.timeoutMs || 5000,
  });
  await client.connect();
  return client;
}

async function connectMysql(conn) {
  const mysql = require('mysql2/promise');
  const connection = await mysql.createConnection({
    host: conn.host || 'localhost',
    port: conn.port || 3306,
    database: conn.database || undefined,
    user: conn.username,
    password: conn.password,
    ssl: conn.ssl || undefined,
    connectTimeout: conn.timeoutMs || 5000,
  });
  return connection;
}

async function connectSqlite(conn) {
  if (!conn.file_path) throw new Error('SQLite requires a file path');
  if (!fs.existsSync(conn.file_path)) throw new Error('SQLite file not found: ' + conn.file_path);
  const SQL = await getSqlJs();
  const buffer = fs.readFileSync(conn.file_path);
  const db = new SQL.Database(buffer);
  return wrapSqlJsDb(db);
}

async function connectMongo(conn) {
  const { MongoClient } = require('mongodb');
  const url = conn.connection_string ||
    `mongodb://${conn.username ? encodeURIComponent(conn.username) + ':' + encodeURIComponent(conn.password) + '@' : ''}${conn.host || 'localhost'}:${conn.port || 27017}/${conn.database || ''}`;
  const client = new MongoClient(url, { connectTimeoutMS: 5000, serverSelectionTimeoutMS: 5000 });
  await client.connect();
  return client;
}

async function connect(conn) {
  switch (conn.type) {
    case 'postgres': return connectPostgres(conn);
    case 'mysql':    return connectMysql(conn);
    case 'sqlite':   return connectSqlite(conn);
    case 'mongodb':  return connectMongo(conn);
    default: throw new Error('Unsupported database type: ' + conn.type);
  }
}

// ── Schema Extractors ──

async function extractPostgresSchema(client) {
  const tables = [];
  let totalTables = 0, totalColumns = 0;

  const tableRes = await client.query(`
    SELECT table_name, (SELECT reltuples::integer FROM pg_class WHERE relname = table_name) AS row_count
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `);

  for (const row of tableRes.rows) {
    totalTables++;
    const columns = [];
    const indexes = [];

    const colRes = await client.query(`
      SELECT column_name, data_type, is_nullable, column_default, ordinal_position
      FROM information_schema.columns WHERE table_name = $1 ORDER BY ordinal_position
    `, [row.table_name]);

    const pkRes = await client.query(`
      SELECT kcu.column_name FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name
      WHERE tc.table_name = $1 AND tc.constraint_type = 'PRIMARY KEY'
    `, [row.table_name]);
    const pkCols = new Set(pkRes.rows.map(r => r.column_name));

    for (const c of colRes.rows) {
      totalColumns++;
      columns.push({
        name: c.column_name,
        dataType: c.data_type,
        nullable: c.is_nullable === 'YES',
        isPk: pkCols.has(c.column_name),
        defaultValue: c.column_default,
        ordinal: c.ordinal_position,
      });
    }

    const idxRes = await client.query(`
      SELECT indexname, indexdef FROM pg_indexes WHERE tablename = $1
    `, [row.table_name]);
    for (const i of idxRes.rows) {
      const cols = i.indexdef.match(/\(([^)]+)\)/);
      indexes.push({
        name: i.indexname,
        columns: cols ? cols[1].split(',').map(s => s.trim()) : [],
        uniqueFlag: i.indexdef.toUpperCase().includes('UNIQUE'),
      });
    }

    tables.push({ name: row.table_name, rowCount: row.row_count || 0, schemaName: 'public', columns, indexes });
  }

  const fkRes = await client.query(`
    SELECT tc.constraint_name, kcu.table_name AS source_table, kcu.column_name,
           ccu.table_name AS target_table, ccu.column_name AS target_column
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name AND tc.table_name = kcu.table_name
    JOIN information_schema.constraint_column_usage ccu ON tc.constraint_name = ccu.constraint_name
    WHERE tc.table_schema = 'public' AND tc.constraint_type = 'FOREIGN KEY'
  `);
  const relationships = fkRes.rows.map(r => ({
    constraintName: r.constraint_name,
    sourceTable: r.source_table,
    sourceColumn: r.column_name,
    targetTable: r.target_table,
    targetColumn: r.target_column,
  }));

  await client.end();
  return { tables, relationships, summary: { tables: totalTables, columns: totalColumns } };
}

async function extractMysqlSchema(client) {
  const tables = [];
  const relationships = [];
  let totalTables = 0, totalColumns = 0;
  const dbName = client.config.database;

  const [tableRows] = await client.query(`
    SELECT table_name, table_rows FROM information_schema.tables
    WHERE table_schema = ? AND table_type = 'BASE TABLE' ORDER BY table_name
  `, [dbName]);

  for (const row of tableRows) {
    totalTables++;
    const columns = [];
    const indexes = [];

    const [colRows] = await client.query(`
      SELECT column_name, data_type, is_nullable, column_default, ordinal_position, column_key
      FROM information_schema.columns WHERE table_schema = ? AND table_name = ? ORDER BY ordinal_position
    `, [dbName, row.table_name]);

    for (const c of colRows) {
      totalColumns++;
      columns.push({
        name: c.column_name,
        dataType: c.data_type,
        nullable: c.is_nullable === 'YES',
        isPk: c.column_key === 'PRI',
        defaultValue: c.column_default,
        ordinal: c.ordinal_position,
      });
    }

    const [idxRows] = await client.query(`SHOW INDEX FROM \`${row.table_name}\` FROM \`${dbName}\``);
    const idxMap = {};
    for (const i of idxRows) {
      if (!idxMap[i.Key_name]) idxMap[i.Key_name] = { name: i.Key_name, columns: [], unique: !i.Non_unique };
      idxMap[i.Key_name].columns.push(i.Column_name);
    }
    for (const key in idxMap) {
      indexes.push(idxMap[key]);
    }

    tables.push({ name: row.table_name, rowCount: row.table_rows || 0, schemaName: dbName, columns, indexes });
  }

  const [fkRows] = await client.query(`
    SELECT tc.constraint_name, kcu.table_name AS source_table, kcu.column_name,
           kcu.referenced_table_name, kcu.referenced_column_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu ON tc.constraint_name = kcu.constraint_name AND tc.table_name = kcu.table_name
    WHERE tc.table_schema = ? AND tc.constraint_type = 'FOREIGN KEY'
  `, [dbName]);
  for (const r of fkRows) {
    relationships.push({
      constraintName: r.constraint_name,
      sourceTable: r.source_table,
      sourceColumn: r.column_name,
      targetTable: r.referenced_table_name,
      targetColumn: r.referenced_column_name,
    });
  }

  await client.end();
  return { tables, relationships, summary: { tables: totalTables, columns: totalColumns } };
}

async function extractSqliteSchema(client) {
  const tables = [];
  const relationships = [];
  let totalTables = 0, totalColumns = 0;

  const tableRows = client.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all();

  for (const row of tableRows) {
    totalTables++;
    const columns = [];
    const indexes = [];

    const colInfos = client.prepare(`PRAGMA table_info(\`${row.name}\`)`).all();
    for (const c of colInfos) {
      totalColumns++;
      columns.push({
        name: c.name,
        dataType: c.type || 'TEXT',
        nullable: !c.notnull,
        isPk: !!c.pk,
        defaultValue: c.dflt_value,
        ordinal: c.cid,
      });
    }

    const idxList = client.prepare(`PRAGMA index_list(\`${row.name}\`)`).all();
    for (const i of idxList) {
      const idxInfo = client.prepare(`PRAGMA index_info(\`${i.name}\`)`).all();
      indexes.push({
        name: i.name,
        columns: idxInfo.map(ii => ii.name),
        uniqueFlag: !!i.unique,
      });
    }

    let rowCount = 0;
    try {
      const countRow = client.prepare(`SELECT COUNT(*) as cnt FROM \`${row.name}\``).get();
      rowCount = countRow.cnt;
    } catch (_) {}

    tables.push({ name: row.name, rowCount, schemaName: null, columns, indexes });

    const fkInfos = client.prepare(`PRAGMA foreign_key_list(\`${row.name}\`)`).all();
    for (const fk of fkInfos) {
      relationships.push({
        constraintName: fk.id ? `fk_${row.name}_${fk.id}` : null,
        sourceTable: row.name,
        sourceColumn: fk.from,
        targetTable: fk.table,
        targetColumn: fk.to,
      });
    }
  }

  client.close();
  return { tables, relationships, summary: { tables: totalTables, columns: totalColumns } };
}

async function extractMongoSchema(client) {
  const tables = [];
  const relationships = [];
  let totalTables = 0, totalColumns = 0;
  const db = client.db();

  const collections = await db.listCollections().toArray();

  for (const coll of collections) {
    totalTables++;
    const columns = [];
    const fieldTypes = {};
    let docCount = 0;

    try {
      docCount = await db.collection(coll.name).countDocuments({}, { timeout: 3000 });
      const sample = await db.collection(coll.name).find().limit(100).toArray();
      for (const doc of sample) {
        for (const key of Object.keys(doc)) {
          if (key === '_id') continue;
          const val = doc[key];
          let type = typeof val;
          if (val === null) type = 'null';
          else if (Array.isArray(val)) type = 'array';
          else if (type === 'object') type = 'object';
          if (!fieldTypes[key]) fieldTypes[key] = new Set();
          fieldTypes[key].add(type);
        }
      }
    } catch (_) {}

    for (const [fieldName, types] of Object.entries(fieldTypes)) {
      totalColumns++;
      columns.push({
        name: fieldName,
        dataType: Array.from(types).join('|'),
        nullable: types.has('null'),
        isPk: fieldName === '_id',
        defaultValue: null,
        ordinal: 0,
      });
    }

    tables.push({ name: coll.name, rowCount: docCount, schemaName: db.databaseName, columns, indexes: [] });
  }

  await client.close();
  return { tables, relationships, summary: { tables: totalTables, columns: totalColumns } };
}

async function extractSchema(client, type) {
  switch (type) {
    case 'postgres': return extractPostgresSchema(client);
    case 'mysql':    return extractMysqlSchema(client);
    case 'sqlite':   return extractSqliteSchema(client);
    case 'mongodb':  return extractMongoSchema(client);
    default: throw new Error('Unsupported type: ' + type);
  }
}

// ── Query Runners ──

async function runPostgresQuery(client, query) {
  const result = await client.query(query);
  if (result.rows && result.rows.length !== undefined) {
    const columns = result.fields ? result.fields.map(f => f.name) : [];
    return { columns, rows: result.rows.map(r => columns.map(c => r[c])) };
  }
  return { columns: [], rows: [], affectedCount: result.rowCount || 0 };
}

async function runMysqlQuery(client, query) {
  const [rows, fields] = await client.query(query);
  if (Array.isArray(rows)) {
    const columns = fields ? fields.map(f => f.name) : (rows.length > 0 ? Object.keys(rows[0]) : []);
    return { columns, rows: rows.map(r => columns.map(c => r[c])) };
  }
  return { columns: [], rows: [], affectedCount: rows.affectedRows || 0 };
}

async function runSqliteQuery(client, query) {
  const stmt = client.prepare(query);
  const columns = stmt.columns().map(c => c.name);
  const rows = stmt.all();
  stmt.free();
  return { columns, rows: rows.map(r => columns.map(c => r[c])) };
}

async function runMongoQuery(client, query) {
  const db = client.db();
  let parsed;

  try {
    parsed = JSON.parse(query.replace(/'/g, '"'));
  } catch (_) {
    // If it's not valid JSON, try as aggregate pipeline format
    parsed = JSON.parse(query.replace(/'/g, '"'));
  }

  const collName = parsed.collection;
  if (!collName) throw new Error('MongoDB query requires { collection, ... }');
  const coll = db.collection(collName);

  if (parsed.method === 'insertOne') {
    const result = await coll.insertOne(parsed.document || {});
    return { columns: ['insertedId'], rows: [[result.insertedId]] };
  }

  if (parsed.method === 'updateOne') {
    const result = await coll.updateOne(parsed.filter || {}, parsed.update || {});
    return { columns: ['matchedCount', 'modifiedCount'],
             rows: [[result.matchedCount, result.modifiedCount]] };
  }

  if (parsed.method === 'deleteOne') {
    const result = await coll.deleteOne(parsed.filter || {});
    return { columns: ['deletedCount'], rows: [[result.deletedCount]] };
  }

  if (parsed.method === 'countDocuments') {
    const count = await coll.countDocuments(parsed.filter || {});
    return { columns: ['count'], rows: [[count]] };
  }

  if (parsed.method === 'find') {
    const docs = await coll.find(parsed.filter || {}).limit(100).toArray();
    const columns = docs.length > 0 ? Object.keys(docs[0]) : [];
    return { columns, rows: docs.map(d => columns.map(c => d[c])) };
  }

  // Fallback: aggregate pipeline
  const pipeline = parsed.pipeline || [];
  const docs = await coll.aggregate(pipeline).toArray();
  const columns = docs.length > 0 ? Object.keys(docs[0]) : [];
  return { columns, rows: docs.map(d => columns.map(c => d[c])) };
}

async function runQuery(client, type, query) {
  switch (type) {
    case 'postgres': return runPostgresQuery(client, query);
    case 'mysql':    return runMysqlQuery(client, query);
    case 'sqlite':   return runSqliteQuery(client, query);
    case 'mongodb':  return runMongoQuery(client, query);
    default: throw new Error('Unsupported type: ' + type);
  }
}

// ── Task entry point ──

async function testConnection(conn) {
  const client = await connect(conn);
  await closeClient(client, conn.type);
  return { success: true };
}

async function scan(conn) {
  const client = await connect(conn);
  const schema = await extractSchema(client, conn.type);
  return { success: true, schema };
}

function quoteIdent(type, name) {
  const s = String(name);
  if (type === 'mysql') return '`' + s.replace(/`/g, '``') + '`';
  return '"' + s.replace(/"/g, '""') + '"';
}

function normalizeCell(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'bigint') return v.toString();
  if (v instanceof Date) return isNaN(v.getTime()) ? String(v) : v.toISOString();
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return '<binary ' + v.length + ' bytes>';
  if (typeof v === 'object') {
    if (typeof v.toHexString === 'function') return v.toHexString();
    try { return JSON.stringify(v); } catch (_) { return String(v); }
  }
  return v;
}

async function closeClient(client, type) {
  try {
    if (type === 'mongodb') await client.close();
    else if (type === 'sqlite') client.close();
    else await client.end();
  } catch (_) {}
}

async function gatherMongoCollection(client, name, cap) {
  const cursor = client.db().collection(name).find({});
  if (cap > 0) cursor.limit(cap + 1);
  const docs = await cursor.toArray();
  const columns = [];
  const seen = new Set();
  for (const doc of docs) {
    for (const key of Object.keys(doc)) {
      if (!seen.has(key)) {
        seen.add(key);
        columns.push(key);
      }
    }
  }
  return { columns, rows: docs.map(d => columns.map(c => d[c])) };
}

async function gatherOne(client, type, name, cap) {
  let data;
  if (type === 'mongodb') {
    data = await gatherMongoCollection(client, name, cap);
  } else {
    const sql = 'SELECT * FROM ' + quoteIdent(type, name) + (cap > 0 ? ' LIMIT ' + (cap + 1) : '');
    data = await runQuery(client, type, sql);
  }
  let rows = data.rows || [];
  let truncated = false;
  if (cap > 0 && rows.length > cap) {
    rows = rows.slice(0, cap);
    truncated = true;
  }
  return {
    table: name,
    columns: data.columns || [],
    rows: rows.map(r => r.map(normalizeCell)),
    truncated,
  };
}

async function gatherTables(conn, tables, limit) {
  const cap = Number(limit) > 0 ? Math.floor(Number(limit)) : 0;
  let client;
  try {
    client = await connect(conn);
  } catch (err) {
    return { success: false, error: err.message };
  }
  const results = [];
  try {
    for (const name of tables || []) {
      try {
        results.push(await gatherOne(client, conn.type, name, cap));
      } catch (err) {
        results.push({ table: name, columns: [], rows: [], truncated: false, error: err.message });
      }
    }
  } finally {
    await closeClient(client, conn.type);
  }
  return { success: true, results, limit: cap };
}
async function executeQuery(conn, query, queryTimeout) {
  if (query && typeof query === 'object' && query.gather) {
    return gatherTables(conn, query.tables, query.limit);
  }
  const client = await connect(conn);
  const timer = setTimeout(() => { try { client.end(); } catch (_) {} }, queryTimeout || 30000);
  try {
    const result = await runQuery(client, conn.type, query);
    clearTimeout(timer);
    try { await client.end(); } catch (_) {}
    return { success: true, ...result };
  } catch (err) {
    clearTimeout(timer);
    try { await client.end(); } catch (_) {}
    return { success: false, error: err.message };
  }
}

module.exports = async function (type, payload) {
  switch (type) {
    case 'db:testConnection':
      return testConnection(payload.conn);
    case 'db:scan':
      return scan(payload.conn);
    case 'db:executeQuery':
      return executeQuery(payload.conn, payload.query, payload.timeout);
    default:
      throw new Error('Unknown dbInspector task type: ' + type);
  }
};
