'use strict';

const { ipcMain } = require('electron');
const fs = require('fs');
const gitService = require('./gitService.js');
const prefetchService = require('./prefetchService.js');

const QUIET_MS = 300;
const MAX_WAIT_MS = 1500;
const IGNORED = /(^|\/)(node_modules|\.next|\.nuxt)(\/|$)/;
const GIT_STATE = /^\.git\/(index|HEAD|MERGE_HEAD|CHERRY_PICK_HEAD|REBASE_HEAD|ORIG_HEAD|FETCH_HEAD|packed-refs|refs\/.+)$/;
const GIT_REFS = /^\.git\/(HEAD|packed-refs|refs\/.+)$/;

let _active = null;
let _registered = false;

function stop() {
  if (!_active) return;
  clearTimeout(_active.timer);
  try { _active.watcher.close(); } catch (_) {}
  _active = null;
}

function flush(entry) {
  if (_active !== entry) return;
  const files = Array.from(entry.files, ([file, modifiedAt]) => ({ file, modifiedAt }));
  const refs = entry.refs;
  entry.files.clear();
  entry.refs = false;
  entry.firstAt = 0;
  gitService.clearCache(entry.repoPath);
  if (refs) prefetchService.invalidate('branches:' + entry.repoPath);
  if (!entry.sender.isDestroyed()) {
    entry.sender.send('git:changed', { repoPath: entry.repoPath, files, refs });
  }
}

function schedule(entry) {
  const now = Date.now();
  if (!entry.firstAt) entry.firstAt = now;
  clearTimeout(entry.timer);
  const wait = Math.max(0, Math.min(QUIET_MS, entry.firstAt + MAX_WAIT_MS - now));
  entry.timer = setTimeout(() => flush(entry), wait);
}

function onChange(entry, filename) {
  if (_active !== entry) return;
  const file = String(filename || '').replace(/\\/g, '/');
  if (IGNORED.test(file)) return;
  if (file === '.git' || file.startsWith('.git/')) {
    if (file.endsWith('.lock') || !GIT_STATE.test(file)) return;
    if (GIT_REFS.test(file)) entry.refs = true;
  } else if (file) {
    entry.files.set(file, Date.now());
  }
  schedule(entry);
}

function start(repoPath, sender) {
  stop();
  const entry = { repoPath, sender, files: new Map(), refs: false, firstAt: 0, timer: null, watcher: null };
  try {
    entry.watcher = fs.watch(repoPath, { recursive: true }, (_type, filename) => onChange(entry, filename));
  } catch (err) {
    console.error('[GitWatch] could not watch ' + repoPath + ':', err.message);
    return { success: false, error: err.message };
  }
  entry.watcher.on('error', (err) => {
    console.error('[GitWatch] watcher error:', err.message);
    if (_active === entry) stop();
  });
  _active = entry;
  return { success: true };
}

function register() {
  if (_registered) return;
  _registered = true;
  ipcMain.handle('git:watch', (event, repoPath) => start(repoPath, event.sender));
  ipcMain.handle('git:unwatch', (_event, repoPath) => {
    if (_active && _active.repoPath === repoPath) stop();
    return { success: true };
  });
}

module.exports = { register, stop };