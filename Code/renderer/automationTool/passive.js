const BAR_STYLE = 'display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:0 0 14px;padding:10px 14px;'
  + 'border:1px solid var(--border-default);border-radius:10px;background:var(--bg-surface)';

function node(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function ago(ts) {
  if (!ts) return 'no passive activity yet';
  const minutes = Math.max(0, Math.round((Date.now() - ts) / 60000));
  return minutes < 1 ? 'last activity just now' : 'last activity ' + minutes + 'm ago';
}

export async function mountPassive(container) {
  const api = window.automationPassiveAPI;
  const anchor = container && container.querySelector('.atk-toolbar');
  if (!api || !anchor) return;
  const existing = container.querySelector('[data-passive-bar]');
  if (existing) existing.remove();

  const bar = node('div');
  bar.setAttribute('data-passive-bar', '');
  bar.style.cssText = BAR_STYLE;
  anchor.insertAdjacentElement('afterend', bar);

  let data = null;
  let chosen = '';
  let note = '';

  async function reload() {
    const res = await api.get();
    if (!res || !res.ok) throw new Error('Could not load passive mode settings');
    data = res;
    if (!chosen || !data.repos.some((repo) => repo.path === chosen)) {
      const active = data.repos.find((repo) => repo.active);
      chosen = active ? active.path : (data.repos[0] ? data.repos[0].path : '');
    }
    draw();
  }

  async function update(patch) {
    await api.set(patch);
    await reload();
  }

  function draw() {
    bar.replaceChildren();
    const settings = data.settings;

    const toggleLabel = node('label', '');
    toggleLabel.style.cssText = 'display:inline-flex;align-items:center;gap:8px;font-weight:700;font-size:13px;cursor:pointer';
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = settings.enabled;
    toggle.addEventListener('change', () => update({ enabled: toggle.checked }).catch((err) => { note = err.message; draw(); }));
    toggleLabel.append(toggle, node('span', '', 'Passive mode'));

    const status = node('span', 'atk-muted', settings.enabled
      ? 'On - ' + settings.bindingCount + ' chat(s) bound, ' + ago(settings.lastActivityAt)
      : 'Off - AI tabs are not answered automatically');

    const probeTime = settings.lastBridgeProbeAt
      ? new Date(settings.lastBridgeProbeAt).toLocaleTimeString()
      : 'never';
    const replyTime = settings.lastPassiveReplyAt
      ? new Date(settings.lastPassiveReplyAt).toLocaleTimeString()
      : 'never';
    const replyReason = settings.lastPassiveReplyReason || 'no reply received';
    const trace = node('span', 'atk-muted',
      'AI Tabs checks: ' + settings.bridgeProbeCount + ', last ' + probeTime
      + ' | Helper reply: ' + replyReason + ', last ' + replyTime
      + (settings.lastPassiveReplyTicketId ? ' · ' + settings.lastPassiveReplyTicketId : ''));

    const check = node('button', 'atk-btn atk-btn--ghost', 'Refresh status');
    check.type = 'button';
    check.addEventListener('click', () => reload().catch((err) => { note = err.message; draw(); }));

    const select = document.createElement('select');
    select.style.cssText = 'width:auto;min-width:180px';
    for (const repo of data.repos) {
      const option = node('option', '', repo.name + (repo.active ? ' (current)' : ''));
      option.value = repo.path;
      select.appendChild(option);
    }
    select.value = chosen;
    select.addEventListener('change', () => { chosen = select.value; });

    const copy = node('button', 'atk-btn atk-btn--primary', 'Copy primer');
    copy.type = 'button';
    copy.disabled = !data.repos.length;
    copy.addEventListener('click', async () => {
      const res = await api.primer(chosen);
      if (!res || !res.ok) {
        note = (res && res.error) || 'Could not build the primer';
        draw();
        return;
      }
      await navigator.clipboard.writeText(res.text);
      note = 'Primer copied (repo=' + res.token + '). Paste it as the first message of that AI chat.';
      draw();
    });

    const fallbackLabel = node('label', 'atk-muted');
    fallbackLabel.style.cssText = 'display:inline-flex;align-items:center;gap:6px;cursor:pointer';
    const fallback = document.createElement('input');
    fallback.type = 'checkbox';
    fallback.checked = settings.fallbackActiveRepo;
    fallback.addEventListener('change', () => update({ fallbackActiveRepo: fallback.checked }).catch((err) => { note = err.message; draw(); }));
    fallbackLabel.append(fallback, node('span', '', 'Use the current project when a chat has no repo tag'));

    const forget = node('button', 'atk-btn atk-btn--ghost', 'Forget chat bindings');
    forget.type = 'button';
    forget.addEventListener('click', async () => {
      await api.clearBindings();
      await reload();
    });

    bar.append(toggleLabel, status, trace, check, select, copy, fallbackLabel, forget);
    if (note) {
      const line = node('div', 'atk-muted', note);
      line.style.cssText = 'flex:1 0 100%';
      bar.appendChild(line);
    }
  }

  await reload();
}