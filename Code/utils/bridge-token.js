'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const DIR_NAME = '.helper-tool';
const FILE_NAME = 'bridge.json';
const ROLES = ['helper', 'researcher'];

function bridgeDir(opts) {
  return (opts && opts.dir) || path.join(os.homedir(), DIR_NAME);
}

function bridgeFile(opts) {
  return path.join(bridgeDir(opts), FILE_NAME);
}

function readRaw(opts) {
  try {
    const data = JSON.parse(fs.readFileSync(bridgeFile(opts), 'utf8'));
    if (data && typeof data === 'object') return data;
  } catch {
    /* missing or corrupt: start fresh */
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
  fs.renameSync(tmp, file);
}

function loadOrCreateToken(opts) {
  const current = normalize(readRaw(opts));
  if (current.token) return current.token;
  current.token = crypto.randomBytes(24).toString('hex');
  writeRaw(opts, current);
  return current.token;
}

function publish({ role, port }, opts) {
  if (!ROLES.includes(role)) throw new Error('unknown bridge role: ' + role);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error('invalid port');
  const current = normalize(readRaw(opts));
  if (!current.token) current.token = crypto.randomBytes(24).toString('hex');
  current.ports[role] = port;
  writeRaw(opts, current);
  return current;
}

function unpublish(role, opts) {
  if (!ROLES.includes(role)) return false;
  try {
    const current = normalize(readRaw(opts));
    if (!(role in current.ports)) return false;
    delete current.ports[role];
    if (!current.token) return false;
    writeRaw(opts, current);
    return true;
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