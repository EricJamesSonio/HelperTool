'use strict';

const fs = require('fs');
const path = require('path');

const MAX_BYTES = 1024 * 1024;
const KEEP_FILES = 3;
const MAX_VALUE = 300;
const SKIPPED_KEYS = new Set([
  'token', 'x-local-token', 'authorization', 'dataBase64', 'images', 'text', 'prompt',
  'content', 'files', 'tree', 'body',
]);

let enabled = process.env.BRIDGE_AUDIT === '1';
let directory = '';

function configure(options) {
  const opts = options && typeof options === 'object' ? options : {};
  if (typeof opts.enabled === 'boolean') enabled = opts.enabled;
  if (typeof opts.dir === 'string') directory = opts.dir;
}

function resolveDir() {
  if (directory) return directory;
  try {
    const { app } = require('electron');
    if (app && typeof app.getPath === 'function') directory = app.getPath('userData');
  } catch {
    directory = '';
  }
  return directory || process.env.BRIDGE_AUDIT_DIR || '';
}

function scrub(fields) {
  const out = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const key of Object.keys(fields)) {
    if (SKIPPED_KEYS.has(key)) continue;
    const value = fields[key];
    if (typeof value === 'string') out[key] = value.slice(0, MAX_VALUE);
    else if (typeof value === 'number' || typeof value === 'boolean') out[key] = value;
  }
  return out;
}

function rotate(file) {
  try {
    if (fs.statSync(file).size < MAX_BYTES) return;
    for (let index = KEEP_FILES - 1; index >= 1; index -= 1) {
      const from = file + '.' + index;
      if (fs.existsSync(from)) fs.renameSync(from, file + '.' + (index + 1));
    }
    fs.renameSync(file, file + '.1');
  } catch {
    // The log is best effort; rotation problems never affect the bridge.
  }
}

function audit(event, fields) {
  if (!enabled) return false;
  const base = resolveDir();
  if (!base) return false;
  try {
    const file = path.join(base, 'bridge-audit.log');
    rotate(file);
    const line = JSON.stringify(Object.assign({ at: new Date().toISOString(), event }, scrub(fields)));
    fs.appendFileSync(file, line + '\n');
    return true;
  } catch {
    return false;
  }
}

function ticketOf(pathname) {
  const match = /^\/jobs\/([^/?]+)/.exec(String(pathname || ''));
  return match ? decodeURIComponent(match[1]) : '';
}

function wrapAuditedClient(base) {
  const wrapped = Object.create(base);
  wrapped.post = async function post(pathname, body, options) {
    const data = body && typeof body === 'object' ? body : {};
    const fields = { path: pathname, ticketId: ticketOf(pathname), commandId: data.commandId, mode: data.mode };
    audit('helper_post', fields);
    try {
      return await base.post(pathname, body, options);
    } catch (err) {
      const reason = err && err.body && typeof err.body === 'object' ? err.body.reason : '';
      audit('helper_post_failed', Object.assign({ status: err && err.status, reason }, fields));
      throw err;
    }
  };
  return wrapped;
}

module.exports = { audit, configure, wrapAuditedClient };