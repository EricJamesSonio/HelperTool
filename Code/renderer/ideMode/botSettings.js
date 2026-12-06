import { confirmDialog } from '../utils/confirmDialog.js';

const LS_KEY = 'helpertool-ide-bots';
const LS_ENABLED = 'helpertool-ide-bots-enabled';
const CSS_ID = 'ideBotSettingsCss';
const MAX_BOTS = 12;
const MAX_NAME = 24;
const FALLBACK_COLOR = '#0a84ff';
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const SHAPES = [
  ['classic', 'Classic'],
  ['slim', 'Slim'],
  ['fat', 'Fat'],
  ['twin', 'Twin head'],
  ['cyclops', 'Cyclops'],
];
const ZONES = [
  ['nav', 'Navbar'],
  ['bottom', 'Bottom'],
  ['both', 'Both'],
];
const DEFAULT_BOTS = [{ id: 'bot-1', name: 'ES Bot', active: true, color: null, shape: 'classic', zone: 'nav' }];

let overlay = null;

export function injectCss() {
  if (document.getElementById(CSS_ID)) return;
  const link = document.createElement('link');
  link.id = CSS_ID;
  link.rel = 'stylesheet';
  link.href = './styles/ide-bot-settings.css';
  document.head.appendChild(link);
}

function cleanName(value, fallback) {
  const s = String(value || '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
  return s || fallback;
}

function cleanColor(value) {
  return typeof value === 'string' && COLOR_RE.test(value) ? value.toLowerCase() : null;
}

function cleanShape(value) {
  return SHAPES.some((s) => s[0] === value) ? value : 'classic';
}

function cleanZone(value) {
  return ZONES.some((z) => z[0] === value) ? value : 'nav';
}

function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function cloneDefaults() {
  return DEFAULT_BOTS.map((b) => ({
    id: b.id,
    name: b.name,
    active: b.active,
    color: b.color,
    shape: b.shape,
    zone: b.zone,
  }));
}

function themeColor() {
  let v = '';
  try {
    v = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
  } catch (_) {
    v = '';
  }
  if (COLOR_RE.test(v)) return v.toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(v);
  if (short) return ('#' + short[1] + short[1] + short[2] + short[2] + short[3] + short[3]).toLowerCase();
  return FALLBACK_COLOR;
}

async function askConfirm(html) {
  if (overlay) overlay.classList.add('behind');
  try {
    return await confirmDialog(html);
  } finally {
    if (overlay) overlay.classList.remove('behind');
  }
}

export function isEnabled() {
  try {
    return localStorage.getItem(LS_ENABLED) !== '0';
  } catch (_) {
    return true;
  }
}

export function setEnabled(on) {
  try {
    localStorage.setItem(LS_ENABLED, on ? '1' : '0');
  } catch (_) {}
}

export function loadBots() {
  let raw = null;
  try {
    raw = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
  } catch (_) {
    raw = null;
  }
  if (!Array.isArray(raw)) return cloneDefaults();
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push({
      id: item.id,
      name: cleanName(item.name, 'Bot'),
      active: item.active !== false,
      color: cleanColor(item.color),
      shape: cleanShape(item.shape),
      zone: cleanZone(item.zone),
    });
    if (out.length >= MAX_BOTS) break;
  }
  return out;
}

export function saveBots(list) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(list));
  } catch (_) {}
}

function newId(list) {
  const used = new Set(list.map((b) => b.id));
  let id = '';
  do {
    id = 'bot-' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
  } while (used.has(id));
  return id;
}

export function openModal(onChange) {
  if (overlay) return;
  injectCss();
  overlay = document.createElement('div');
  overlay.className = 'ide-bs-overlay';
  overlay.innerHTML =
    '<div class="ide-bs-card" role="dialog" aria-label="Welcome bot settings">' +
      '<div class="ide-bs-head">' +
        '<span class="ide-bs-title">Welcome bots</span>' +
        '<button type="button" class="ide-bs-x" title="Close">&times;</button>' +
      '</div>' +
      '<div class="ide-bs-master">' +
        '<span class="ide-bs-master-label"></span>' +
        '<button type="button" class="ide-bs-btn ide-bs-master-btn"></button>' +
      '</div>' +
      '<div class="ide-bs-hint">Zone sets where a bot plays: the navbar, the bottom bar, or both (it jumps between them). Deactivate hides a bot, Remove deletes it.</div>' +
      '<div class="ide-bs-list"></div>' +
      '<div class="ide-bs-add">' +
        '<input class="ide-bs-name ide-bs-new" type="text" maxlength="24" placeholder="Name for a new bot" spellcheck="false" autocomplete="off" />' +
        '<button type="button" class="ide-bs-btn ide-bs-addbtn">Add bot</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(overlay);

  const listEl = overlay.querySelector('.ide-bs-list');
  const addIn = overlay.querySelector('.ide-bs-new');
  const addBtn = overlay.querySelector('.ide-bs-addbtn');
  const xBtn = overlay.querySelector('.ide-bs-x');
  const masterLabel = overlay.querySelector('.ide-bs-master-label');
  const masterBtn = overlay.querySelector('.ide-bs-master-btn');
  let confirming = false;

  const notify = (list) => {
    saveBots(list);
    if (typeof onChange === 'function') onChange(list);
  };

  const close = () => {
    document.removeEventListener('keydown', onKey, true);
    if (overlay) overlay.remove();
    overlay = null;
  };

  function onKey(e) {
    if (e.key !== 'Escape' || confirming) return;
    e.preventDefault();
    e.stopPropagation();
    close();
  }

  const paintMaster = () => {
    const on = isEnabled();
    masterLabel.textContent = on ? 'Bots are enabled' : 'All bots are disabled';
    masterBtn.textContent = on ? 'Disable all bots' : 'Enable all bots';
    masterBtn.classList.toggle('ide-bs-deactivate', on);
    masterBtn.classList.toggle('ide-bs-activate', !on);
    listEl.classList.toggle('all-off', !on);
  };

  masterBtn.addEventListener('click', () => {
    setEnabled(!isEnabled());
    paintMaster();
    if (typeof onChange === 'function') onChange(loadBots());
  });

  const paintDot = (dot, bot) => {
    dot.style.background = bot.active && bot.color ? bot.color : '';
  };

  const makeSelect = (options, value, cls, title) => {
    const sel = document.createElement('select');
    sel.className = cls;
    sel.title = title;
    for (const o of options) {
      const opt = document.createElement('option');
      opt.value = o[0];
      opt.textContent = o[1];
      sel.appendChild(opt);
    }
    sel.value = value;
    return sel;
  };

  const render = () => {
    const bots = loadBots();
    listEl.innerHTML = '';
    if (!bots.length) {
      const empty = document.createElement('div');
      empty.className = 'ide-bs-empty';
      empty.textContent = 'No bots yet. Add one below.';
      listEl.appendChild(empty);
    }
    for (const bot of bots) {
      const row = document.createElement('div');
      row.className = 'ide-bs-row' + (bot.active ? '' : ' off');

      const dot = document.createElement('span');
      dot.className = 'ide-bs-dot';
      paintDot(dot, bot);

      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'ide-bs-name';
      input.maxLength = MAX_NAME;
      input.value = bot.name;
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.addEventListener('input', () => {
        const value = input.value.replace(/\s+/g, ' ').trim();
        if (!value) return;
        const list = loadBots();
        const item = list.find((x) => x.id === bot.id);
        if (!item) return;
        item.name = value.slice(0, MAX_NAME);
        notify(list);
      });
      input.addEventListener('blur', () => {
        if (input.value.trim()) return;
        const item = loadBots().find((x) => x.id === bot.id);
        input.value = item ? item.name : 'Bot';
      });

      const shape = makeSelect(SHAPES, bot.shape, 'ide-bs-shape', 'Body style');
      shape.addEventListener('change', () => {
        const list = loadBots();
        const item = list.find((x) => x.id === bot.id);
        if (!item) return;
        item.shape = cleanShape(shape.value);
        notify(list);
      });

      const zone = makeSelect(ZONES, bot.zone, 'ide-bs-shape ide-bs-zone', 'Where this bot plays: navbar, bottom, or both');
      zone.addEventListener('change', () => {
        const list = loadBots();
        const item = list.find((x) => x.id === bot.id);
        if (!item) return;
        item.zone = cleanZone(zone.value);
        notify(list);
      });

      const color = document.createElement('input');
      color.type = 'color';
      color.className = 'ide-bs-color';
      color.title = 'Bot color';
      color.value = bot.color || themeColor();

      const reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'ide-bs-btn ide-bs-reset';
      reset.textContent = 'Default';
      reset.title = 'Use the theme color';
      reset.disabled = !bot.color;

      color.addEventListener('input', () => {
        const list = loadBots();
        const item = list.find((x) => x.id === bot.id);
        if (!item) return;
        item.color = cleanColor(color.value);
        paintDot(dot, item);
        reset.disabled = !item.color;
        notify(list);
      });

      reset.addEventListener('click', () => {
        const list = loadBots();
        const item = list.find((x) => x.id === bot.id);
        if (!item) return;
        item.color = null;
        notify(list);
        render();
      });

      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'ide-bs-btn ide-bs-toggle ' + (bot.active ? 'ide-bs-deactivate' : 'ide-bs-activate');
      toggle.textContent = bot.active ? 'Deactivate' : 'Activate';
      toggle.addEventListener('click', () => {
        const list = loadBots();
        const item = list.find((x) => x.id === bot.id);
        if (!item) return;
        item.active = !item.active;
        notify(list);
        render();
      });

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'ide-bs-btn ide-bs-remove';
      del.textContent = 'Remove';
      del.addEventListener('click', async () => {
        if (confirming) return;
        confirming = true;
        let ok = false;
        try {
          ok = await askConfirm('Delete the bot <b>' + escHtml(bot.name) + '</b>? This cannot be undone.');
        } finally {
          confirming = false;
        }
        if (!ok || !overlay) return;
        const list = loadBots().filter((x) => x.id !== bot.id);
        notify(list);
        render();
      });

      row.append(dot, input, shape, zone, color, reset, toggle, del);
      listEl.appendChild(row);
    }
    addBtn.disabled = bots.length >= MAX_BOTS;
    paintMaster();
  };

  const addBot = () => {
    const list = loadBots();
    if (list.length >= MAX_BOTS) return;
    const name = cleanName(addIn.value, 'Bot ' + (list.length + 1));
    list.push({ id: newId(list), name, active: true, color: null, shape: 'classic', zone: 'nav' });
    addIn.value = '';
    notify(list);
    render();
  };

  addBtn.addEventListener('click', addBot);
  addIn.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    addBot();
  });
  xBtn.addEventListener('click', close);
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) close();
  });
  overlay.addEventListener('keydown', (e) => e.stopPropagation());
  document.addEventListener('keydown', onKey, true);
  render();
}