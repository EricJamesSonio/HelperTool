'use strict';

const net = require('net');
const tls = require('tls');
const { ipcMain, safeStorage } = require('electron');
const workerProxy = require('./workerProxy.js');
const { normalizeUrl } = require('../utils/deployProviders.js');
const { detectProvider } = require('../utils/deployDetect.js');

const HTTP_TIMEOUT_MS = 90000;
const DB_TIMEOUT_MS = 20000;
const DB_STRING = /^(postgres|postgresql|mysql|mongodb|mongodb\+srv|redis|rediss):\/\/(?:([^\/?#]*)@)?([^\/?#]+)(?:\/([^?#]*))?(?:\?([^#]*))?/i;
const LOG_HEADERS = ['server', 'content-type', 'content-length', 'x-powered-by', 'cache-control', 'location', 'x-vercel-id', 'x-vercel-error', 'rndr-id', 'x-render-routing', 'cf-ray', 'x-nf-request-id', 'fly-request-id'];

function decode(value) {
  try {
    return decodeURIComponent(value);
  } catch (_) {
    return value;
  }
}

function seal(text) {
  try {
    if (safeStorage.isEncryptionAvailable()) return safeStorage.encryptString(text).toString('base64');
  } catch (_) {}
  return '';
}

function unseal(sealed) {
  try {
    return safeStorage.decryptString(Buffer.from(sealed, 'base64'));
  } catch (_) {
    return '';
  }
}

function parseDb(raw) {
  const m = DB_STRING.exec(raw);
  if (!m) return null;
  const scheme = m[1].toLowerCase();
  const auth = m[2] || '';
  const split = auth.indexOf(':');
  const password = split === -1 ? '' : auth.slice(split + 1);
  const first = m[3].split(',')[0];
  const hostPort = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(first);
  if (!hostPort) return null;
  let type = scheme;
  if (scheme.startsWith('postgres')) type = 'postgres';
  else if (scheme.startsWith('mongodb')) type = 'mongodb';
  else if (scheme.startsWith('redis')) type = 'redis';
  return {
    type,
    scheme,
    host: hostPort[1].replace(/^\[|\]$/g, ''),
    port: hostPort[2] ? Number(hostPort[2]) : 0,
    database: decode(m[4] || ''),
    username: decode(split === -1 ? auth : auth.slice(0, split)),
    password: decode(password),
    rawPassword: password,
    params: new URLSearchParams(m[5] || ''),
  };
}

function tcpCheck(host, port, secure) {
  return new Promise((resolve, reject) => {
    const options = secure ? { host, port, servername: host, rejectUnauthorized: false } : { host, port };
    const socket = secure ? tls.connect(options) : net.connect(options);
    socket.setTimeout(DB_TIMEOUT_MS);
    socket.once(secure ? 'secureConnect' : 'connect', () => {
      socket.destroy();
      resolve();
    });
    socket.once('timeout', () => {
      socket.destroy();
      reject(new Error('Connection timed out'));
    });
    socket.once('error', reject);
  });
}

async function checkDb(raw, db) {
  const masked = db.rawPassword ? raw.replace(':' + db.rawPassword + '@', ':****@') : raw;
  const logs = [];
  const log = (level, text) => logs.push({ level, text });
  const base = { kind: 'db', masked, sealed: seal(raw), provider: detectProvider(db.host, null), logs };
  const local = /^(localhost|127\.|::1$)/i.test(db.host);
  const mode = String(db.params.get('sslmode') || db.params.get('ssl-mode') || db.params.get('ssl') || '').toLowerCase();
  const ssl = !local && !/disable|false/.test(mode);
  const defaultPorts = { postgres: 5432, mysql: 3306, mongodb: 27017, redis: 6379 };
  const facts = [
    ['Type', db.type],
    ['Host', db.host],
    ['Port', String(db.port || (db.scheme === 'mongodb+srv' ? 'from DNS' : defaultPorts[db.type] || '-'))],
    ['Database', db.database || '-'],
  ];
  const started = Date.now();
  log('info', 'Connecting to ' + db.type + ' at ' + db.host + (db.port ? ':' + db.port : ''));
  try {
    if (db.type === 'redis') {
      await tcpCheck(db.host, db.port || 6379, db.scheme === 'rediss');
      const ms = Date.now() - started;
      log('ok', 'Port is open (' + ms + ' ms). Login was not tested.');
      facts.push(['Response time', ms + ' ms'], ['Login', 'not tested']);
      return Object.assign(base, { facts, reached: true, tone: 'ok', label: 'Reachable', detail: 'Port open - ' + ms + ' ms - login not tested' });
    }
    if (db.type !== 'mongodb') {
      log('info', ssl ? 'TLS on' : 'TLS off');
      facts.push(['TLS', ssl ? 'on' : 'off']);
    }
    const conn = {
      type: db.type,
      host: db.host,
      port: db.port,
      database: db.database,
      username: db.username,
      password: db.password,
      connection_string: db.type === 'mongodb' ? raw : null,
      ssl: ssl ? { rejectUnauthorized: /verify/.test(mode) } : false,
      timeoutMs: DB_TIMEOUT_MS,
    };
    await workerProxy.send('db:testConnection', { conn }, DB_TIMEOUT_MS + 10000);
    const ms = Date.now() - started;
    log('ok', 'Connected and logged in (' + ms + ' ms)');
    facts.push(['Response time', ms + ' ms'], ['Login', 'OK']);
    return Object.assign(base, { facts, reached: true, tone: 'ok', label: 'Connected', detail: 'Login OK - ' + ms + ' ms' });
  } catch (err) {
    let message = String(err.message || err.code || 'Connection failed');
    if (db.password) message = message.split(db.password).join('****');
    log('error', (err.code ? err.code + ': ' : '') + message);
    facts.push(['Error', message]);
    return Object.assign(base, { facts, reached: false, tone: 'down', label: 'Failed', detail: message });
  }
}

async function checkHttp(url) {
  const logs = [];
  const log = (level, text) => logs.push({ level, text });
  const host = new URL(url).hostname;
  const started = Date.now();
  log('info', 'GET ' + url);
  try {
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
    const ms = Date.now() - started;
    const type = String(res.headers.get('content-type') || '').split(';')[0];
    const status = res.status;
    log(status >= 400 ? 'error' : 'ok', status + ' ' + res.statusText + ' in ' + ms + ' ms');
    if (res.url && res.url !== url) log('info', 'Redirected to ' + res.url);
    for (const name of LOG_HEADERS) {
      const value = res.headers.get(name);
      if (value) log('info', name + ': ' + value);
    }
    if (status >= 400) {
      const body = (await res.text().catch(() => '')).trim();
      log('error', body ? 'Body: ' + body.slice(0, 800) : 'Body is empty');
    } else if (res.body) {
      res.body.cancel().catch(() => {});
    }
    let tone = 'ok';
    let label = 'Up';
    if (status >= 500) {
      tone = 'down';
      label = 'Down (server error)';
    } else if (status >= 400) {
      tone = 'warn';
      label = status === 401 || status === 403 ? 'Responding (protected)' : 'Responding';
    }
    const detail = status + ' ' + res.statusText + ' - ' + ms + ' ms' + (type ? ' - ' + type : '');
    const facts = [
      ['Type', 'Website / API'],
      ['Host', host],
      ['HTTP status', status + ' ' + res.statusText],
      ['Response time', ms + ' ms'],
      ['Content type', type || '-'],
      ['Server', res.headers.get('server') || '-'],
    ];
    return { kind: 'http', url, reached: true, tone, label, detail, facts, provider: detectProvider(host, res.headers), logs };
  } catch (err) {
    const cause = err.cause || {};
    const message = err.name === 'TimeoutError'
      ? 'No answer within ' + HTTP_TIMEOUT_MS / 1000 + ' s'
      : String(cause.code || cause.message || err.message);
    log('error', message);
    const facts = [['Type', 'Website / API'], ['Host', host], ['Error', message]];
    return { kind: 'http', url, reached: false, tone: 'down', label: 'Down', detail: message, facts, provider: detectProvider(host, null), logs };
  }
}

function register() {
  ipcMain.handle('deploy:check', async (_event, payload) => {
    const p = payload || {};
    const raw = String(p.sealed ? unseal(p.sealed) : p.target || '').trim();
    const db = parseDb(raw);
    if (db) return checkDb(raw, db);
    const local = /^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(raw);
    const url = /\s/.test(raw) ? '' : normalizeUrl(local ? 'http://' + raw : raw);
    if (!url) return { invalid: true };
    return checkHttp(url);
  });
}

module.exports = { register };