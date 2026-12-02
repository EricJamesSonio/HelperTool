import { state } from './app_manager/appState.js';
import { ensureTerminalUI } from './app_manager/toolsManager.js';
import { showConfirmDialog } from './shortcut-setup.js';

const COLORS = ['#34d399', '#22d3ee', '#a78bfa', '#f0b429', '#fb923c', '#f472b6', '#94a3b8'];
const DEFAULT_COLOR = '#34d399';
const HEX = /^#[0-9a-fA-F]{6}$/;

let items = [];
let host = null;
let addBtn = null;
let editorEl = null;
let exitBound = false;

const runtime = new Map();
const busy = new Set();

function esc(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function safeColor(color) {
  return HEX.test(color || '') ? color : DEFAULT_COLOR;
}

function repoName() {
  return (state.selectedRepoPath || '').split(/[/\\]/).pop();
}

function labelFor(item) {
  return `${item.name} \u2014 ${repoName()}`;
}

function initials(name) {
  const text = String(name || '').trim();
  if (!text) return '?';
  const parts = text.split(/[\s_-]+/).filter(Boolean);
  if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase();
  return text.slice(0, 2).toUpperCase();
}

function ensureHost() {
  if (host) return true;
  const clientBtn = document.getElementById('clientBtn');
  if (!clientBtn) return false;

  host = document.createElement('span');
  host.id = 'shortcutExtras';
  host.className = 'shortcut-extras';

  addBtn = document.createElement('button');
  addBtn.id = 'addShortcutBtn';
  addBtn.type = 'button';
  addBtn.className = 'tool-btn shortcut-add-btn';
  addBtn.textContent = '+';
  addBtn.title = 'Add a shortcut button for this repo';
  addBtn.addEventListener('click', () => {
    if (!state.selectedRepoPath) return;
    openEditor(null);
  });

  clientBtn.after(host);
  host.after(addBtn);
  return true;
}

async function deleteItem(item) {
  const repoPath = state.selectedRepoPath;
  if (!repoPath) return false;
  const confirmed = await showConfirmDialog(`Delete the "${item.name}" button?`);
  if (!confirmed) return false;
  try {
    const rt = runtime.get(item.id);
    if (rt && rt.running) {
      try {
        const termUI = await ensureTerminalUI();
        termUI.killTerminalByLabel(labelFor(item));
      } catch (_) {}
    }
    await window.electronAPI.shortcutSetConfig({ repoPath, type: 'extra-delete', id: item.id });
    runtime.delete(item.id);
    await reloadExtraShortcuts();
    return true;
  } catch (err) {
    console.error('[ShortcutExtras] Delete failed:', err);
    return false;
  }
}

function buildButton(item) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'tool-btn shortcut-btn shortcut-custom';
  btn.dataset.id = item.id;
  btn.style.setProperty('--sc', safeColor(item.color));

  const text = document.createElement('span');
  text.className = 'shortcut-custom-text';
  text.textContent = initials(item.name);
  btn.appendChild(text);

  const del = document.createElement('span');
  del.className = 'shortcut-custom-del';
  del.setAttribute('role', 'button');
  del.title = `Delete "${item.name}"`;
  del.innerHTML =
    '<svg viewBox="0 0 10 10" width="8" height="8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2 2l6 6M8 2L2 8"/></svg>';
  del.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    deleteItem(item);
  });
  btn.appendChild(del);

  const rt = runtime.get(item.id);
  const running = !!(rt && rt.running);
  if (running) btn.classList.add('shortcut-running');
  btn.title = running
    ? `${item.name} is running \u2014 ${item.command}`
    : `Run ${item.name}: ${item.command} (right-click to edit)`;

  btn.addEventListener('click', () => toggleRun(item));
  btn.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    openEditor(item);
  });
  return btn;
}

function render() {
  if (!ensureHost()) return;
  const clientBtn = document.getElementById('clientBtn');
  const hidden = !!clientBtn && clientBtn.style.display === 'none';
  addBtn.style.display = hidden ? 'none' : '';
  addBtn.disabled = !state.selectedRepoPath;
  host.innerHTML = '';
  if (hidden) return;
  items.forEach((item) => host.appendChild(buildButton(item)));
}

async function toggleRun(item) {
  if (!state.selectedRepoPath || busy.has(item.id)) return;
  busy.add(item.id);
  try {
    const rt = runtime.get(item.id) || { termId: null, running: false };
    const label = labelFor(item);
    const termUI = await ensureTerminalUI();

    if (rt.running) {
      if (!termUI.hasTabWithLabel(label)) {
        rt.running = false;
        rt.termId = null;
        runtime.set(item.id, rt);
        render();
        return;
      }
      const confirmed = await showConfirmDialog(`Stop ${item.name}?`);
      if (confirmed) {
        termUI.killTerminalByLabel(label);
        rt.running = false;
        rt.termId = null;
        runtime.set(item.id, rt);
        render();
      }
      return;
    }

    const termId = await termUI.openShortcutTerminal(item.cwd, label, item.command);
    runtime.set(item.id, { termId, running: true });
    render();
  } catch (err) {
    console.error('[ShortcutExtras] Run failed:', err);
  } finally {
    busy.delete(item.id);
  }
}

function bindTerminalExit() {
  if (exitBound) return;
  exitBound = true;
  window.electronAPI?.onTerminalExit?.((payload) => {
    for (const rt of runtime.values()) {
      if (rt.termId && payload && rt.termId === payload.id) {
        rt.termId = null;
        rt.running = false;
        render();
        break;
      }
    }
  });
}

function closeEditor() {
  if (editorEl) {
    editorEl.remove();
    editorEl = null;
  }
}

function openEditor(item) {
  closeEditor();
  const repoPath = state.selectedRepoPath;
  if (!repoPath) return;

  const editing = !!item;
  const cur = item || { id: '', name: '', color: DEFAULT_COLOR, cwd: repoPath, command: '' };
  let color = safeColor(cur.color);

  const overlay = document.createElement('div');
  overlay.className = 'shortcut-setup-overlay';

  const swatches = COLORS
    .map((c) => `<button type="button" class="sc-swatch" data-color="${c}" style="--c:${c}" title="${c}"></button>`)
    .join('');

  overlay.innerHTML = `
    <div class="shortcut-setup-modal">
      <div class="shortcut-setup-header">
        <h3>${editing ? 'Edit' : 'Add'} Shortcut Button</h3>
        <button class="shortcut-setup-close">&times;</button>
      </div>
      <div class="shortcut-setup-body">
        <div class="shortcut-setup-field">
          <label>Button name</label>
          <input type="text" class="shortcut-setup-input sc-name" value="${esc(cur.name)}" placeholder="e.g. Worker, Docs, Tests" maxlength="40" spellcheck="false"/>
        </div>
        <div class="shortcut-setup-field">
          <label>Color</label>
          <div class="sc-swatches">
            ${swatches}
            <input type="color" class="sc-color-input" value="${color}" title="Custom color"/>
          </div>
        </div>
        <div class="shortcut-setup-field">
          <label>Working directory</label>
          <input type="text" class="shortcut-setup-input sc-cwd" value="${esc(cur.cwd || repoPath)}" placeholder="e.g. C:/project/code" spellcheck="false"/>
        </div>
        <div class="shortcut-setup-field">
          <label>Command to run</label>
          <input type="text" class="shortcut-setup-input sc-cmd" value="${esc(cur.command)}" placeholder="e.g. npm run worker" spellcheck="false"/>
        </div>
        <p class="shortcut-setup-hint">This button belongs to this repo only. Left-click runs the command in the Terminal panel. Hover the button and click the x to delete it, or right-click to edit.</p>
      </div>
      <div class="shortcut-setup-footer">
        ${editing ? '<button class="shortcut-setup-btn shortcut-setup-btn-delete">Delete</button>' : ''}
        <button class="shortcut-setup-btn shortcut-setup-btn-cancel">Cancel</button>
        <button class="shortcut-setup-btn shortcut-setup-btn-save">Save</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  editorEl = overlay;

  const nameInput = overlay.querySelector('.sc-name');
  const cwdInput = overlay.querySelector('.sc-cwd');
  const cmdInput = overlay.querySelector('.sc-cmd');
  const colorInput = overlay.querySelector('.sc-color-input');
  const swatchEls = Array.from(overlay.querySelectorAll('.sc-swatch'));

  const setColor = (next) => {
    color = safeColor(next);
    colorInput.value = color;
    swatchEls.forEach((el) => {
      el.classList.toggle('active', el.dataset.color.toLowerCase() === color.toLowerCase());
    });
  };
  setColor(color);

  swatchEls.forEach((el) => el.addEventListener('click', () => setColor(el.dataset.color)));
  colorInput.addEventListener('input', () => setColor(colorInput.value));

  const save = async () => {
    const name = nameInput.value.trim();
    const cwd = cwdInput.value.trim();
    const command = cmdInput.value.trim();
    if (!name) { nameInput.focus(); return; }
    if (!cwd) { cwdInput.focus(); return; }
    if (!command) { cmdInput.focus(); return; }
    const id = cur.id || `sc_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    try {
      await window.electronAPI.shortcutSetConfig({
        repoPath,
        type: 'extra',
        item: { id, name, color, cwd, command },
      });
      closeEditor();
      await reloadExtraShortcuts();
    } catch (err) {
      console.error('[ShortcutExtras] Save failed:', err);
    }
  };

  overlay.querySelector('.shortcut-setup-close').addEventListener('click', closeEditor);
  overlay.querySelector('.shortcut-setup-btn-cancel').addEventListener('click', closeEditor);
  overlay.querySelector('.shortcut-setup-btn-save').addEventListener('click', save);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeEditor(); });
  overlay.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeEditor();
    if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT' && e.target.type !== 'color') save();
  });

  const delBtn = overlay.querySelector('.shortcut-setup-btn-delete');
  if (delBtn) {
    delBtn.addEventListener('click', async () => {
      const removed = await deleteItem(cur);
      if (removed) closeEditor();
    });
  }

  setTimeout(() => nameInput.focus(), 100);
}

export function setExtraShortcuts(list) {
  items = Array.isArray(list) ? list : [];
  render();
}

export async function reloadExtraShortcuts() {
  const repoPath = state.selectedRepoPath;
  if (!repoPath) {
    setExtraShortcuts([]);
    return;
  }
  try {
    const cfg = await window.electronAPI.shortcutGetConfig(repoPath);
    if (repoPath !== state.selectedRepoPath) return;
    setExtraShortcuts(cfg && cfg.extra);
  } catch (err) {
    console.error('[ShortcutExtras] Load failed:', err);
    setExtraShortcuts([]);
  }
}

function init() {
  ensureHost();
  bindTerminalExit();
  render();
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', init);
} else {
  init();
}