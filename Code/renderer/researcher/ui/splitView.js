import { state, addAccount, findAccountByEmail } from '../state.js';
import { initPromptEditor } from './left/promptEditor.js';
import { renderAccountList } from './home.js';
import { mountTabBar, updateTabs, rememberType, describe } from './tabBar.js';

let _resizeObserver = null;
let _editorReady = false;

const byId = (id) => document.getElementById(id);

function showBadge(text) {
  byId('rsSaveAccount')?.classList.add('rs-hidden');
  byId('rsAccountInfo')?.classList.remove('rs-hidden');
  const badge = byId('rsAccountBadge');
  if (badge) badge.textContent = text;
}

function showAccount(account) {
  state.activeUrl = account.url;
  state.selectedAccount = { url: account.url, name: account.name, type: account.type, id: account.id };

  const titleEl = byId('rsLeftTitle');
  if (titleEl) titleEl.textContent = account.name;

  if (state.accounts.some((a) => a.id === account.id)) {
    showBadge(account.name);
    return;
  }
  byId('rsSaveAccount')?.classList.remove('rs-hidden');
  byId('rsAccountInfo')?.classList.add('rs-hidden');
  setupSaveAccount(account);
}

export function openSplitView(researcher, accountId) {
  byId('rsHome').classList.add('rs-hidden');
  const splitView = byId('rsSplitView');
  splitView.classList.remove('rs-hidden');
  splitView.style.display = 'flex';

  rememberType(accountId, researcher.type);
  showAccount({ ...researcher, id: accountId });

  if (!_editorReady) {
    _editorReady = true;
    initPromptEditor();
    const backBtn = byId('rsBackBtn');
    if (backBtn) {
      backBtn.textContent = 'Accounts';
      backBtn.title = 'Manage accounts';
      backBtn.addEventListener('click', goBack);
    }
  }

  ensureBrowserView(researcher.url, accountId);
  startLayoutSync();
}

export async function restoreTabs() {
  const snapshot = await window.electronAPI.researcher.tabs({ action: 'list' });
  if (!state.open) return;

  const tab = snapshot.tabs.find((t) => t.id === snapshot.activeId) || snapshot.tabs[0];
  if (!tab) {
    if (isSplitViewActive()) goBack();
    return;
  }

  if (isSplitViewActive()) {
    await resizeBrowserView();
    await window.electronAPI.researcher.showBrowserView();
    return;
  }

  const account = describe(tab.accountId, tab.url);
  openSplitView(account, account.id);
}

function setupSaveAccount(account) {
  const saveBtn = byId('rsSaveBtn');
  const input = byId('rsSaveInput');
  const errorEl = byId('rsSaveError');
  if (!saveBtn || !input) return;
  input.value = '';
  if (errorEl) errorEl.textContent = '';

  const fail = (text) => {
    if (errorEl) errorEl.textContent = text;
  };

  const doSave = () => {
    fail('');
    const email = input.value.trim();
    if (!email) return fail('Please enter an email or label.');
    if (findAccountByEmail(email, account.type)) return fail('An account with that email is already saved.');
    addAccount({ id: account.id, email, type: account.type, url: account.url, saved: true });
    showAccount({ ...account, name: email });
    updateTabs();
    renderAccountList();
  };

  saveBtn.onclick = doSave;
  input.onkeydown = (e) => {
    if (e.key === 'Enter') doSave();
  };
}

function goBack() {
  window.electronAPI.researcher.hideBrowserView();
  stopLayoutSync();

  byId('rsSplitView').classList.add('rs-hidden');
  byId('rsSplitView').style.display = 'none';
  byId('rsHome').classList.remove('rs-hidden');
  byId('rsHome').style.display = 'flex';

  state.selectedAccount = null;
  state.activeUrl = null;
}

export { goBack as goHome };

function getLayoutHints() {
  const host = byId('rsViewHost');
  if (!host) return null;
  const rect = host.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  return { leftPanelWidth: Math.round(rect.left), topOffset: Math.round(rect.top) };
}

export async function ensureBrowserView(url, accountId) {
  mountTabBar(accountId, (account) => {
    if (isSplitViewActive()) showAccount(account);
  });
  updateTabs(await window.electronAPI.researcher.createBrowserView(url, getLayoutHints(), accountId));
}

export function isSplitViewActive() {
  const splitView = byId('rsSplitView');
  return splitView && !splitView.classList.contains('rs-hidden');
}

export function resizeBrowserView() {
  const layout = getLayoutHints();
  if (!layout) return Promise.resolve();
  return window.electronAPI.researcher.resizeBrowserView(layout);
}

export function destroyBrowserView() {
  return window.electronAPI.researcher.destroyBrowserView();
}

function startLayoutSync() {
  stopLayoutSync();
  const leftPanel = byId('rsLeftPanel');
  const rightPanel = byId('rsRightPanel');
  if (!leftPanel || !rightPanel) return;
  _resizeObserver = new ResizeObserver(() => resizeBrowserView().catch(console.error));
  _resizeObserver.observe(leftPanel);
  _resizeObserver.observe(rightPanel);
}

function stopLayoutSync() {
  _resizeObserver?.disconnect();
  _resizeObserver = null;
}