const { WebContentsView, ipcMain, app } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_LIVE = 8;
const SWEEP_MS = 30 * 1000;

let _idleMs = 5 * 60 * 1000;
let _getWin = null;
let _tabs = [];
let _activeId = null;
let _attached = null;
let _hidden = true;
let _layout = { leftPanelWidth: 480, topOffset: 134 };
let _hookedWin = null;
let _sweepTimer = null;
let _saveTimer = null;

const storeFile = () => path.join(app.getPath('userData'), 'researcher-tabs.json');
const accountsFile = () => path.join(app.getPath('userData'), 'researcher-accounts.json');
const activeTab = () => _tabs.find((t) => t.id === _activeId);
const liveCount = () => _tabs.filter((t) => t.view).length;
const audible = (t) => t.view.webContents.isCurrentlyAudible();

function mainWin() {
  const win = _getWin && _getWin();
  return win && !win.isDestroyed() ? win : null;
}

function load() {
  try {
    const saved = JSON.parse(fs.readFileSync(storeFile(), 'utf8'));
    _tabs = saved.map((t) => ({ ...t, view: null }));
  } catch (_) {
    _tabs = [];
  }
  const latest = [..._tabs].sort((a, b) => b.lastActive - a.lastActive)[0];
  _activeId = latest ? latest.id : null;
}

function saveNow() {
  clearTimeout(_saveTimer);
  _saveTimer = null;
  try {
    const data = _tabs.map(({ view, job, ...rest }) => rest);
    fs.writeFileSync(storeFile(), JSON.stringify(data));
  } catch (err) {
    console.error('[researcher] save failed:', err.message);
  }
}

function snapshot() {
  return {
    activeId: _activeId,
    tabs: _tabs.map((t) => ({ id: t.id, accountId: t.accountId, url: t.url, title: t.title, sleeping: !t.view })),
  };
}

function changed() {
  if (!_saveTimer) _saveTimer = setTimeout(saveNow, 500);
  const win = mainWin();
  if (win) win.webContents.send('researcher:tabsChanged', snapshot());
}

function detach() {
  const win = mainWin();
  if (_attached && win) win.contentView.removeChildView(_attached);
  _attached = null;
}

function sleep(tab) {
  const view = tab.view;
  if (!view) return;
  if (_attached === view) detach();
  tab.view = null;
  if (!view.webContents.isDestroyed()) view.webContents.close();
}

function wake(tab) {
  if (tab.view) return;
  const view = new WebContentsView({
    webPreferences: {
      partition: 'persist:researcher-' + tab.accountId,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
  });
  tab.view = view;
  const wc = view.webContents;
  wc.on('page-title-updated', (_e, title) => {
    tab.title = title;
    changed();
  });
  wc.on('did-navigate', (_e, url) => {
    tab.url = url;
    changed();
  });
  wc.on('did-navigate-in-page', (_e, url, isMainFrame) => {
    if (!isMainFrame) return;
    tab.url = url;
    changed();
  });
  wc.on('render-process-gone', () => {
    sleep(tab);
    changed();
  });
  wc.loadURL(tab.url).catch(() => {});
}

function applyBounds() {
  const win = mainWin();
  if (!win || !_attached) return;
  const { width, height } = win.getContentBounds();
  const { leftPanelWidth, topOffset } = _layout;
  _attached.setBounds({
    x: leftPanelWidth,
    y: topOffset,
    width: Math.max(100, width - leftPanelWidth),
    height: Math.max(100, height - topOffset),
  });
}

function hookWindow(win) {
  if (_hookedWin === win) return;
  _hookedWin = win;
  win.on('resize', applyBounds);
  win.on('maximize', applyBounds);
  win.on('unmaximize', applyBounds);
}

function render() {
  const win = mainWin();
  const tab = activeTab();
  if (!win || !tab || _hidden) {
    detach();
    return;
  }
  hookWindow(win);
  wake(tab);
  if (_attached !== tab.view) {
    detach();
    win.contentView.addChildView(tab.view);
    _attached = tab.view;
  }
  tab.lastActive = Date.now();
  applyBounds();
}

function trim() {
  const others = _tabs
    .filter((t) => t.view && !t.job && t.id !== _activeId && !audible(t))
    .sort((a, b) => a.lastActive - b.lastActive);
  for (const tab of others) {
    if (liveCount() <= MAX_LIVE) break;
    sleep(tab);
  }
}

function sweep() {
  const now = Date.now();
  let slept = false;
  for (const tab of _tabs) {
    if (!tab.view || tab.job) continue;
    if (tab.id === _activeId && !_hidden) {
      tab.lastActive = now;
    } else if (_idleMs && now - tab.lastActive >= _idleMs && !audible(tab)) {
      sleep(tab);
      slept = true;
    }
  }
  if (slept) changed();
}

function activate(tab) {
  const previous = activeTab();
  if (previous) previous.lastActive = Date.now();
  _activeId = tab.id;
  tab.lastActive = Date.now();
  _hidden = false;
  render();
  trim();
  changed();
}

function openTab(accountId, url, fresh) {
  const mine = _tabs.filter((t) => t.accountId === accountId).sort((a, b) => b.lastActive - a.lastActive);
  let tab = fresh ? null : mine[0];
  if (!tab) {
    tab = { id: crypto.randomUUID().slice(0, 8), accountId, url, title: 'New tab', lastActive: 0, view: null };
    _tabs.push(tab);
  }
  activate(tab);
}

function closeTab(id) {
  const index = _tabs.findIndex((t) => t.id === id);
  if (index < 0) return;
  const [tab] = _tabs.splice(index, 1);
  sleep(tab);
  const next = _tabs[index] || _tabs[index - 1];
  if (_activeId === id && next) {
    activate(next);
    return;
  }
  if (_activeId === id) _activeId = null;
  changed();
}

function wakeAll() {
  const asleep = _tabs.filter((t) => !t.view).sort((a, b) => b.lastActive - a.lastActive);
  asleep.slice(0, Math.max(0, MAX_LIVE - liveCount())).forEach((tab, i) => {
    setTimeout(() => {
      if (!_tabs.includes(tab) || liveCount() >= MAX_LIVE) return;
      tab.lastActive = Date.now();
      wake(tab);
      changed();
    }, i * 200);
  });
}

function isClaudeUrl(url) {
  try {
    return new URL(url).hostname === 'claude.ai';
  } catch (_) {
    return false;
  }
}

function accountNames() {
  try {
    return JSON.parse(fs.readFileSync(accountsFile(), 'utf8'));
  } catch (_) {
    return {};
  }
}

function syncAccounts({ accounts }) {
  const names = {};
  for (const account of Array.isArray(accounts) ? accounts : []) {
    if (account && account.id) names[account.id] = String(account.email || account.id);
  }
  try {
    fs.writeFileSync(accountsFile(), JSON.stringify(names));
  } catch (err) {
    console.error('[researcher] account names not saved:', err.message);
  }
}

function listAccounts() {
  const names = accountNames();
  const found = new Map();
  for (const tab of _tabs) {
    if (!isClaudeUrl(tab.url)) continue;
    const awake = !!tab.view || found.get(tab.accountId)?.state === 'active';
    found.set(tab.accountId, {
      tabId: tab.accountId,
      serviceId: 'claude',
      serviceName: names[tab.accountId] || 'Claude',
      state: awake ? 'active' : 'asleep',
    });
  }
  return [...found.values()];
}

function openJobTab(accountId, url) {
  if (!mainWin()) throw new Error('researcher_not_available');
  const tab = {
    id: crypto.randomUUID().slice(0, 8),
    accountId,
    url,
    title: 'Ticket',
    lastActive: Date.now(),
    view: null,
    job: true,
  };
  _tabs.push(tab);
  wake(tab);
  tab.view.setBounds({ x: 0, y: 0, width: 1200, height: 900 });
  tab.view.webContents.setBackgroundThrottling(false);
  changed();
  return tab.id;
}

function getJobContents(id) {
  const tab = _tabs.find((t) => t.id === id);
  if (!tab) return null;
  tab.job = true;
  if (!tab.view) {
    wake(tab);
    tab.view.setBounds({ x: 0, y: 0, width: 1200, height: 900 });
    changed();
  }
  const contents = tab.view.webContents;
  contents.setBackgroundThrottling(false);
  return contents;
}

function releaseJobTab(id) {
  const tab = _tabs.find((t) => t.id === id);
  if (!tab) return;
  tab.job = false;
  tab.lastActive = Date.now();
  if (tab.view && !tab.view.webContents.isDestroyed()) tab.view.webContents.setBackgroundThrottling(true);
}

const actions = {
  new: ({ accountId, url }) => openTab(accountId, url, true),
  activate: ({ id }) => {
    const tab = _tabs.find((t) => t.id === id);
    if (tab) activate(tab);
  },
  close: ({ id }) => closeTab(id),
  removeAccount: ({ accountId }) => {
    for (const t of _tabs.filter((x) => x.accountId === accountId)) closeTab(t.id);
  },
  sleep: ({ id }) => {
    const tab = _tabs.find((t) => t.id === id);
    if (!tab || tab.job || id === _activeId) return;
    sleep(tab);
    changed();
  },
  sleepOthers: () => {
    for (const t of _tabs) if (t.id !== _activeId && !t.job) sleep(t);
    changed();
  },
  sleepAll: () => {
    _hidden = true;
    detach();
    for (const t of _tabs) if (!t.job) sleep(t);
    changed();
  },
  wakeAll,
  syncAccounts,
  idle: ({ minutes }) => {
    _idleMs = Math.max(0, Number(minutes) || 0) * 60 * 1000;
  },
};

function hide() {
  const tab = activeTab();
  if (tab) tab.lastActive = Date.now();
  _hidden = true;
  detach();
  return { success: true };
}

function register(deps) {
  _getWin = deps.getMainWindow;
  load();
  _sweepTimer = setInterval(sweep, SWEEP_MS);

  ipcMain.handle('researcher:createBrowserView', (_e, { url, accountId, layout }) => {
    if (layout) _layout = { ..._layout, ...layout };
    openTab(accountId, url, false);
    return { success: true, ...snapshot() };
  });

  ipcMain.handle('researcher:tabs', (_e, payload) => {
    if (actions[payload.action]) actions[payload.action](payload);
    return snapshot();
  });

  ipcMain.handle('researcher:instances', () => require('../utils/localResearcherClient').get('/instances'));

  ipcMain.handle('researcher:resizeBrowserView', (_e, { layout } = {}) => {
    if (layout) _layout = { ..._layout, ...layout };
    applyBounds();
    return { success: true };
  });

  ipcMain.handle('researcher:navigate', (_e, { url }) => {
    const tab = activeTab();
    if (!tab || !tab.view) return { success: false, error: 'no browser view' };
    tab.view.webContents.loadURL(url).catch(() => {});
    return { success: true };
  });

  ipcMain.handle('researcher:destroyBrowserView', hide);
  ipcMain.handle('researcher:hideBrowserView', hide);
  ipcMain.handle('researcher:showBrowserView', () => {
    _hidden = false;
    render();
    changed();
  });

  require('./researcherAssist_ipc.js').register(deps);
}

function cleanup() {
  if (!_sweepTimer) return;
  clearInterval(_sweepTimer);
  _sweepTimer = null;
  saveNow();
  for (const tab of _tabs) sleep(tab);
}

module.exports = { register, cleanup, listAccounts, openJobTab, getJobContents, releaseJobTab };
function listInstances() {
  const names = accountNames();
  return _tabs.map((tab) => ({
    id: tab.id,
    accountId: tab.accountId,
    accountName: names[tab.accountId] || 'Not saved',
    title: tab.title,
    url: tab.url,
    sleeping: !tab.view,
    supported: isClaudeUrl(tab.url),
  }));
}

module.exports.listInstances = listInstances;
