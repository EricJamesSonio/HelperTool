let instances = [];

function option(value, text) {
  const el = document.createElement('option');
  el.value = value;
  el.textContent = text;
  return el;
}

function instanceLabel(instance) {
  const parts = [instance.title || 'Untitled tab', instance.id];
  if (!instance.supported) parts.push('Claude only');
  else if (instance.busy) parts.push('busy');
  else if (instance.sleeping) parts.push('asleep');
  return parts.join(' \u00b7 ');
}

function fillTargets(select) {
  const groups = new Map();
  for (const instance of instances) {
    let group = groups.get(instance.accountId);
    if (!group) {
      group = document.createElement('optgroup');
      group.label = instance.accountName;
      groups.set(instance.accountId, group);
    }
    const item = option(instance.id, instanceLabel(instance));
    item.disabled = !instance.supported || instance.busy;
    group.appendChild(item);
  }
  select.replaceChildren(option('', 'New chat'), ...groups.values());
}

export async function mountTargetPicker(scope) {
  instances = [];
  const target = scope.querySelector('[name="target"]');
  const account = scope.querySelector('[name="account"]');
  const note = scope.querySelector('[data-target-note]');
  if (!target || !account) return;
  fillTargets(target);
  target.addEventListener('change', () => {
    const selected = instances.find((item) => item.id === target.value);
    account.disabled = !!selected;
    if (selected && Array.from(account.options).some((item) => item.value === selected.accountId)) {
      account.value = selected.accountId;
    }
  });
  try {
    instances = await window.electronAPI.researcher.instances();
    fillTargets(target);
  } catch (err) {
    if (note) note.textContent = 'Open tabs unavailable: ' + err.message;
  }
}

export function readTarget(scope) {
  const tabId = scope.querySelector('[name="target"]').value;
  if (!tabId) return null;
  const instance = instances.find((item) => item.id === tabId);
  if (!instance) throw new Error('The selected tab is no longer available.');
  return instance;
}