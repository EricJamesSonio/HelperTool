import { state } from '../state.js';
import { getServiceType, getServiceTypes } from '../template.js';
import { mountSidebar, toggleSidebar } from './sidebar.js';

const COLORS = { chatgpt: '#19c37d', claude: '#cc8b54', deepseek: '#4d6bfe' };
const types = new Map();

let _bar = null;
let _currentId = null;
let _shownTabId = null;
let _onAccount = null;
let _onAccounts = null;
let _snapshot = { activeId: null, tabs: [] };

function make(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

function button(className, text, action, id) {
  const el = make('button', className, text);
  el.dataset.action = action;
  if (id) el.dataset.id = id;
  return el;
}

export function rememberType(accountId, type) {
  types.set(accountId, type);
}

function typeFromUrl(url) {
  if (url.includes('claude.ai')) return 'claude';
  if (url.includes('deepseek.com')) return 'deepseek';
  return 'chatgpt';
}

export function describe(accountId, url = '') {
  const saved = state.accounts.find((a) => a.id === accountId);
  const type = saved?.type || types.get(accountId) || typeFromUrl(url);
  const service = getServiceType(type);
  return {
    id: accountId,
    type,
    url: saved?.url || service.url,
    name: saved?.email || service.name,
    label: saved?.email || 'Not saved (' + service.name + ')',
    color: COLORS[type],
  };
}

function chip(tab) {
  const account = describe(tab.accountId, tab.url);
  const active = tab.id === _snapshot.activeId;
  const item = make('div', 'rs-chip');
  item.style.setProperty('--chip', account.color);
  item.classList.toggle('active', active);
  item.classList.toggle('sleeping', tab.sleeping);
  item.title = account.label + '\n' + tab.title + (tab.sleeping ? '\nAsleep, click to wake' : '');

  const main = button('rs-chip-main', '', 'activate', tab.id);
  main.append(make('span', 'rs-chip-account', account.label), make('span', 'rs-chip-title', tab.title));

  item.append(make('span', 'rs-chip-dot'), main);
  if (!active && !tab.sleeping) item.append(button('rs-chip-close', '\u263E', 'sleep', tab.id));
  item.append(button('rs-chip-close', '\u00d7', 'close', tab.id));
  return item;
}

export function updateTabs(snapshot) {
  if (snapshot && snapshot.tabs) {
    _snapshot = snapshot;
    document.dispatchEvent(new CustomEvent('researcher:tabs', { detail: snapshot }));
  }
  if (!_bar) return;

  _bar.replaceChildren(
    button('rs-chip-close', '\u2630', 'sidebar'),
    button('rs-strip-accounts', 'Accounts', 'accounts'),
    ..._snapshot.tabs.map(chip),
    button('rs-chip-add', '+', 'picker')
  );
  document.getElementById('rsViewHost')?.classList.toggle('empty', !_snapshot.tabs.length);

  const active = _snapshot.tabs.find((t) => t.id === _snapshot.activeId);
  if (!active) return;
  if (active.id !== _shownTabId) {
    _shownTabId = active.id;
    _bar.querySelector('.rs-chip.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  if (active.accountId !== _currentId) {
    _currentId = active.accountId;
    _onAccount?.(describe(active.accountId, active.url));
  }
}

async function send(payload) {
  updateTabs(await window.electronAPI.researcher.tabs(payload));
}

function openPicker() {
  document.getElementById('rsPicker')?.remove();
  window.electronAPI.researcher.hideBrowserView();

  const overlay = make('div', 'rs-picker-overlay');
  overlay.id = 'rsPicker';
  const box = make('div', 'rs-picker');
  box.append(make('div', 'rs-picker-heading', 'Open a new tab'));

  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const cancel = () => {
    close();
    window.electronAPI.researcher.showBrowserView();
  };
  function onKey(e) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    cancel();
  }

  const row = (label, meta, color, accountId, url, type) => {
    const el = make('button', 'rs-picker-row');
    el.style.setProperty('--chip', color);
    el.append(make('span', 'rs-chip-dot'), make('span', 'rs-picker-label', label), make('span', 'rs-picker-meta', meta));
    el.addEventListener('click', () => {
      close();
      rememberType(accountId, type);
      send({ action: 'new', accountId, url });
    });
    return el;
  };

  for (const service of getServiceTypes()) {
    box.append(make('div', 'rs-picker-group', service.name));
    for (const account of state.accounts.filter((a) => a.saved && a.type === service.id)) {
      const count = _snapshot.tabs.filter((t) => t.accountId === account.id).length;
      const meta = count ? count + ' open' : '';
      box.append(row(account.email, meta, COLORS[service.id], account.id, account.url, service.id));
    }
    const newId = 'acc-' + Date.now() + '-' + service.id;
    box.append(row('+ Log in to a new ' + service.name + ' account', '', COLORS[service.id], newId, service.url, service.id));
  }

  overlay.append(box);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) cancel();
  });
  document.addEventListener('keydown', onKey, true);
  document.getElementById('rsPanel').append(overlay);
}

function onClick(e) {
  const el = e.target.closest('button[data-action]');
  if (!el) return;
  if (el.dataset.action === 'picker') openPicker();
  else if (el.dataset.action === 'sidebar') toggleSidebar();
  else if (el.dataset.action === 'accounts') _onAccounts?.();
  else send({ action: el.dataset.action, id: el.dataset.id });
}

export function mountTabBar(accountId, onAccount, onAccounts) {
  _currentId = accountId;
  _onAccount = onAccount;
  _onAccounts = onAccounts;
  const splitView = document.getElementById('rsSplitView');
  const panel = document.getElementById('rsRightPanel');
  if (!splitView || !panel) return;
  if (!_bar) {
    _bar = make('div', 'rs-strip');
    _bar.addEventListener('click', onClick);
    _bar.addEventListener('auxclick', (e) => {
      const main = e.target.closest('.rs-chip')?.querySelector('.rs-chip-main');
      if (e.button === 1 && main) send({ action: 'close', id: main.dataset.id });
    });
    _bar.addEventListener('wheel', (e) => {
      _bar.scrollLeft += e.deltaY;
    }, { passive: true });
    const host = make('div', '');
    host.id = 'rsViewHost';
    splitView.prepend(_bar);
    panel.append(host);
    window.electronAPI.researcher.onTabs(updateTabs);
    mountSidebar(send);
  }
  updateTabs();
}