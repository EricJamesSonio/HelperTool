const STORAGE_KEY = 'rs_accounts';

export const state = {
  open: false,
  selectedAccount: null,
  activeUrl: null,
  initialized: false,
  accounts: [],
  addingNew: false,
};

function syncAccounts() {
  const accounts = state.accounts.map((a) => ({ id: a.id, email: a.email }));
  window.electronAPI.researcher.tabs({ action: 'syncAccounts', accounts });
}

export function loadAccounts() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      state.accounts = JSON.parse(raw);
      syncAccounts();
    }
  } catch (e) {
    console.error('[RS] loadAccounts error:', e);
  }
}

export function saveAccounts() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.accounts));
    syncAccounts();
  } catch (e) {
    console.error('[RS] saveAccounts error:', e);
  }
}

export function getSavedAccounts() {
  const saved = state.accounts.filter(a => a.saved);
  return saved;
}

export function findAccountByEmail(email, type) {
  const norm = email.trim().toLowerCase();
  return state.accounts.find(a => a.email?.toLowerCase() === norm && a.type === type);
}

export function addAccount(account) {
  state.accounts.push(account);
  saveAccounts();
}

export function removeAccount(id) {
  state.accounts = state.accounts.filter(a => a.id !== id);
  saveAccounts();
  window.electronAPI.researcher.tabs({ action: 'removeAccount', accountId: id });
}