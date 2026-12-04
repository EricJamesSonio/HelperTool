'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const DIR_NAME = '.helper-tool';
const FILE_NAME = 'bridge.json';
const ROLES = ['helper', 'researcher'];
const READ_ATTEMPTS = 5;
const RENAME_ATTEMPTS = 8;
const LOCK_ATTEMPTS = 40;
const LOCK_WAIT_MS = 25;
const LOCK_STALE_MS = 10000;

function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const end = Date.now() + ms;
    while (Date.now() < end) { /* short busy wait */ }
  }
}

function bridgeDir(opts) {
  return (opts && opts.dir) || path.join(os.homedir(), DIR_NAME);
}

function bridgeFile(opts) {
  return path.join(bridgeDir(opts), FILE_NAME);
}

function readRaw(opts) {
  const file = bridgeFile(opts);
  for (let attempt = 0; attempt < READ_ATTEMPTS; attempt += 1) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (data && typeof data === 'object') return data;
    } catch (err) {
      if (err && err.code === 'ENOENT') return {};
    }
    if (attempt < READ_ATTEMPTS - 1) sleepSync(25 * (attempt + 1));
  }
  return {};
}

function normalize(data) {
  const ports = data.ports && typeof data.ports === 'object' ? data.ports : {};
  const token = typeof data.token === 'string' && data.token.length >= 32 ? data.token : '';
  return { token, ports: { ...ports } };
}

function writeRaw(opts, data) {
  fs.mkdirSync(bridgeDir(opts), { recursive: true });
  const file = bridgeFile(opts);
  const tmp = file + '.' + process.pid + '.tmp';
  const body = JSON.stringify({ ...data, updatedAt: new Date().toISOString() }, null, 2);
  fs.writeFileSync(tmp, body, { mode: 0o600 });
  for (let attempt = 0; attempt < RENAME_ATTEMPTS; attempt += 1) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (err) {
      const transient = err && ['EPERM', 'EBUSY', 'EACCES'].includes(err.code);
      if (!transient || attempt === RENAME_ATTEMPTS - 1) {
        try { fs.unlinkSync(tmp); } catch { /* temp file already gone */ }
        throw err;
      }
      sleepSync(30 * (attempt + 1));
    }
  }
}

function withLock(opts, action) {
  const lockPath = bridgeFile(opts) + '.lock';
  let fd = null;
  try {
    fs.mkdirSync(bridgeDir(opts), { recursive: true });
  } catch { /* the write below reports a real problem */ }
  for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt += 1) {
    try {
      fd = fs.openSync(lockPath, 'wx');
      break;
    } catch (err) {
      if (!err || err.code !== 'EEXIST') break;
      try {
        if (Date.now() - fs.statSync(lockPath).mtimeMs > LOCK_STALE_MS) fs.unlinkSync(lockPath);
      } catch { /* another process removed it */ }
      sleepSync(LOCK_WAIT_MS);
    }
  }
  try {
    return action();
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* already closed */ }
      try { fs.unlinkSync(lockPath); } catch { /* already removed */ }
    }
  }
}

function loadOrCreateToken(opts) {
  const existing = normalize(readRaw(opts));
  if (existing.token) return existing.token;
  return withLock(opts, () => {
    const current = normalize(readRaw(opts));
    if (current.token) return current.token;
    current.token = crypto.randomBytes(24).toString('hex');
    writeRaw(opts, current);
    return current.token;
  });
}

function publish({ role, port }, opts) {
  if (!ROLES.includes(role)) throw new Error('unknown bridge role: ' + role);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error('invalid port');
  return withLock(opts, () => {
    const current = normalize(readRaw(opts));
    if (!current.token) current.token = crypto.randomBytes(24).toString('hex');
    current.ports[role] = port;
    writeRaw(opts, current);
    return current;
  });
}

function unpublish(role, opts) {
  if (!ROLES.includes(role)) return false;
  try {
    return withLock(opts, () => {
      const current = normalize(readRaw(opts));
      if (!(role in current.ports)) return false;
      delete current.ports[role];
      if (!current.token) return false;
      writeRaw(opts, current);
      return true;
    });
  } catch {
    return false;
  }
}

function readPorts(opts) {
  return normalize(readRaw(opts)).ports;
}

function getPort(role, opts) {
  const port = readPorts(opts)[role];
  return Number.isInteger(port) ? port : 0;
}

function getToken(opts) {
  return normalize(readRaw(opts)).token;
}

module.exports = {
  ROLES,
  bridgeDir,
  bridgeFile,
  loadOrCreateToken,
  getToken,
  publish,
  unpublish,
  readPorts,
  getPort,
};