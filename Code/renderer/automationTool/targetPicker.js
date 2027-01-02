import { state } from './state.js';

let instances = [];

export function tabOptions(list) {
  const totals = new Map();
  for (const item of list) totals.set(item.accountName, (totals.get(item.accountName) || 0) + 1);
  const seen = new Map();
  return list.map((item, index) => {
    const number = (seen.get(item.accountName) || 0) + 1;
    seen.set(item.accountName, number);
    const name = item.accountName + (totals.get(item.accountName) > 1 ? ' #' + number : '');
    const parts = [(index + 1) + '. ' + name, item.title || 'Untitled tab'];
    if (!item.supported) parts.push('Claude only');
    else if (item.busy) parts.push('busy');
    else if (item.sleeping) parts.push('asleep');
    return { value: 'tab:' + item.id, text: parts.join(' \u00b7 '), disabled: !item.supported || !!item.busy };
  });
}

function accountOptions() {
  return state.accounts.map((account) => ({
    value: 'account:' + account.tabId,
    text: account.serviceName + (account.state === 'asleep' ? ' \u00b7 asleep' : ''),
    disabled: !['active', 'asleep'].includes(account.state),
  }));
}

function group(label, items) {
  const el = document.createElement('optgroup');
  el.label = label;
  for (const item of items) {
    const option = document.createElement('option');
    option.value = item.value;
    option.textContent = item.text;
    option.disabled = item.disabled;
    el.appendChild(option);
  }
  return el;
}

export function fillTargets(scope) {
  const select = scope.querySelector('[name="target"]');
  if (!select) return;
  const previous = select.value;
  const tabItems = tabOptions(instances);
  const accountItems = accountOptions();
  const groups = [];
  if (tabItems.length) groups.push(group('Continue an open tab', tabItems));
  if (accountItems.length) groups.push(group('New chat (by account)', accountItems));
  select.replaceChildren(...groups);
  const kept = [...tabItems, ...accountItems].find((item) => item.value === previous && !item.disabled);
  const fallback = accountItems.find((item) => !item.disabled);
  const chosen = kept || fallback;
  select.value = chosen ? chosen.value : '';
}

export async function mountTargetPicker(scope) {
  instances = [];
  fillTargets(scope);
  try {
    instances = await window.electronAPI.researcher.instances();
    fillTargets(scope);
  } catch (err) {
    const note = scope.querySelector('[data-target-note]');
    if (note) note.textContent = 'Open tabs unavailable: ' + err.message;
  }
}

export function readTarget(scope) {
  const value = scope.querySelector('[name="target"]').value;
  const id = value.slice(value.indexOf(':') + 1);
  if (value.startsWith('tab:')) {
    const instance = instances.find((item) => item.id === id);
    if (!instance) throw new Error('The selected tab is no longer available.');
    return { accountId: instance.accountId, tabId: instance.id, serviceId: 'claude' };
  }
  const account = state.accounts.find((item) => item.tabId === id);
  if (!value || !account) return null;
  return { accountId: account.tabId, tabId: '', serviceId: account.serviceId };
}