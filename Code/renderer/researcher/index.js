import { state, loadAccounts, saveAccounts } from './state.js';
import { getTemplate } from './template.js';
import { initHome, renderAccountList } from './ui/home.js';
import { isSplitViewActive, restoreTabs } from './ui/splitView.js';

let _initialized = false;

function announce() {
  document.dispatchEvent(new CustomEvent('researcher:visibility', { detail: { open: state.open } }));
}

export function initResearcher() {
  if (_initialized) return;
  _initialized = true;

  loadAccounts();

  document.body.insertAdjacentHTML('beforeend', getTemplate());

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.open) {
      closeResearcher();
    }
  });

  initHome();
}

export function openResearcher() {
  if (!_initialized) initResearcher();
  loadAccounts();

  const panel = document.getElementById('rsPanel');
  if (!panel) return;
  panel.classList.add('open');
  state.open = true;
  announce();
  renderAccountList();
  restoreTabs().catch(console.error);
}

export function closeResearcher() {
  if (isSplitViewActive()) {
    window.electronAPI.researcher.hideBrowserView();
  }

  const panel = document.getElementById('rsPanel');
  if (panel) {
    panel.classList.remove('open');
    state.open = false;
    announce();
    saveAccounts();
  }
}

export function isOpen() {
  return state.open;
}