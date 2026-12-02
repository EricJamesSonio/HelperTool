const { ipcMain } = require('electron');
const path = require('path');

const DEFAULT_EXTRA_COLOR = '#34d399';
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function resolveCwd(repoPath, cwd) {
  const value = String(cwd || '').trim();
  if (!value) return repoPath;
  return path.isAbsolute(value) ? value : path.resolve(repoPath, value);
}

function ensureShortcuts(cfg, repoPath) {
  if (!cfg.projects) cfg.projects = {};
  if (!cfg.projects[repoPath]) cfg.projects[repoPath] = {};
  if (!cfg.projects[repoPath].shortcuts) cfg.projects[repoPath].shortcuts = {};
  return cfg.projects[repoPath].shortcuts;
}

function cleanExtra(repoPath, item) {
  if (!item || !item.id) return null;
  const name = String(item.name || '').trim().slice(0, 40);
  const command = String(item.command || '').trim();
  if (!name || !command) return null;
  return {
    id: String(item.id).slice(0, 64),
    name,
    color: HEX_COLOR.test(item.color || '') ? item.color : DEFAULT_EXTRA_COLOR,
    cwd: resolveCwd(repoPath, item.cwd),
    command,
  };
}

function register({ config }) {
  ipcMain.handle('shortcut:getConfig', (_, repoPath) => {
    if (!repoPath) return null;
    const cfg = config.readConfig();
    const project = cfg.projects?.[repoPath];
    return project?.shortcuts || null;
  });

  ipcMain.handle('shortcut:setConfig', (_, payload) => {
    const { repoPath, type } = payload || {};
    if (!repoPath || !type) return false;

    const cfg = config.readConfig();
    const shortcuts = ensureShortcuts(cfg, repoPath);

    if (type === 'extra') {
      const item = cleanExtra(repoPath, payload.item);
      if (!item) return false;
      const list = Array.isArray(shortcuts.extra) ? shortcuts.extra : [];
      const idx = list.findIndex((entry) => entry.id === item.id);
      if (idx >= 0) list[idx] = item;
      else list.push(item);
      shortcuts.extra = list;
    } else if (type === 'extra-delete') {
      const list = Array.isArray(shortcuts.extra) ? shortcuts.extra : [];
      shortcuts.extra = list.filter((entry) => entry.id !== payload.id);
    } else {
      shortcuts[type] = {
        cwd: resolveCwd(repoPath, payload.cwd),
        command: payload.command,
      };
    }

    config.writeConfig(cfg);
    return true;
  });
}

module.exports = { register };