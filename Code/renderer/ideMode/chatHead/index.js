import { createPanel } from './panel.js';
import { runFunction } from './actions.js';
import { init as initBrowserToggle } from './browserToggle.js';
import { createBubbles } from './bubbles.js';
import { createBot, botColor } from '../../automationTool/pixelBot.js';

const POS_KEY = 'helpertool-ide-chathead-pos';
const COLOR_MS = 10000;
const PANEL_W = 400;

let btn = null;
let panel = null;
let bubbles = null;
let flashTimer = 0;
let colorTimer = 0;
let mood = '';
let color = '';
let drag = null;
let justDragged = false;

function injectCss() {
  if (!document.getElementById('ideChatHeadCss')) {
    const link = document.createElement('link');
    link.id = 'ideChatHeadCss';
    link.rel = 'stylesheet';
    link.href = './styles/ide-chat-head.css';
    document.head.appendChild(link);
  }
  if (!document.getElementById('ideChatHeadBotCss')) {
    const bot = document.createElement('link');
    bot.id = 'ideChatHeadBotCss';
    bot.rel = 'stylesheet';
    bot.href = './styles/automation-tool.css';
    document.head.appendChild(bot);
  }
}

function applyColor(next) {
  color = next;
  if (!btn) return;
  btn.style.setProperty('--bot', color);
  const svg = btn.querySelector('svg');
  if (svg) svg.style.setProperty('--bot', color);
}

function randomColor() {
  let next = color;
  for (let i = 0; i < 12 && next === color; i++) {
    next = botColor(String(Math.random()) + String(Date.now()) + i);
  }
  return next;
}

function setMood(next) {
  if (!btn || mood === next) return;
  mood = next;
  btn.replaceChildren(createBot('chathead', next, 36));
  const svg = btn.querySelector('svg');
  if (svg && color) svg.style.setProperty('--bot', color);
}

function baseMood() {
  return panel && panel.isOpen() ? 'active' : 'idle';
}

function positionPanel() {
  if (!btn || !panel || !panel.isOpen()) return;
  const r = btn.getBoundingClientRect();
  const el = panel.el;
  const w = Math.min(PANEL_W, window.innerWidth - 16);
  const left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8);
  const above = r.top - 16;
  const below = window.innerHeight - r.bottom - 16;
  el.style.width = w + 'px';
  el.style.left = left + 'px';
  el.style.right = 'auto';
  if (above >= below || above >= 360) {
    el.style.top = 'auto';
    el.style.bottom = window.innerHeight - r.top + 8 + 'px';
    el.style.maxHeight = Math.max(200, above - 8) + 'px';
  } else {
    el.style.bottom = 'auto';
    el.style.top = r.bottom + 8 + 'px';
    el.style.maxHeight = Math.max(200, below - 8) + 'px';
  }
}

function syncButton() {
  if (!btn || !panel) return;
  btn.classList.toggle('open', panel.isOpen());
  setMood(baseMood());
  positionPanel();
  if (bubbles && panel.isOpen()) bubbles.hide();
}

function closePanel() {
  if (!panel) return;
  panel.close();
  syncButton();
}

function togglePanel() {
  if (justDragged) {
    justDragged = false;
    return;
  }
  if (!panel) return;
  if (panel.isOpen()) panel.close();
  else panel.open();
  syncButton();
}

function onResult(res) {
  if (!btn) return;
  btn.classList.remove('ok');
  btn.classList.remove('bad');
  const good = !!(res && res.ok);
  btn.classList.add(good ? 'ok' : 'bad');
  setMood(good ? 'done' : 'failed');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    btn.classList.remove('ok');
    btn.classList.remove('bad');
    setMood(baseMood());
  }, 2000);
}

function onDocDown(e) {
  if (!panel || !panel.isOpen()) return;
  if (panel.el.contains(e.target) || (btn && btn.contains(e.target))) return;
  closePanel();
}

function loadPos() {
  try {
    const p = JSON.parse(localStorage.getItem(POS_KEY));
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) return p;
  } catch (_) {
    return null;
  }
  return null;
}

function savePos(x, y) {
  try {
    localStorage.setItem(POS_KEY, JSON.stringify({ x, y }));
  } catch (_) {}
}

function applyPos(x, y) {
  const w = btn.offsetWidth || 54;
  const h = btn.offsetHeight || 54;
  const cx = Math.min(Math.max(0, x), Math.max(0, window.innerWidth - w));
  const cy = Math.min(Math.max(0, y), Math.max(0, window.innerHeight - h));
  btn.style.left = cx + 'px';
  btn.style.top = cy + 'px';
  btn.style.right = 'auto';
  btn.style.bottom = 'auto';
  return { x: cx, y: cy };
}

function onPointerDown(e) {
  if (e.button !== 0) return;
  const r = btn.getBoundingClientRect();
  drag = { sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, moved: false };
  try {
    btn.setPointerCapture(e.pointerId);
  } catch (_) {}
}

function onPointerMove(e) {
  if (!drag) return;
  const dx = e.clientX - drag.sx;
  const dy = e.clientY - drag.sy;
  if (!drag.moved && Math.hypot(dx, dy) < 5) return;
  drag.moved = true;
  btn.classList.add('dragging');
  applyPos(drag.ox + dx, drag.oy + dy);
  positionPanel();
}

function onPointerUp() {
  if (!drag) return;
  const moved = drag.moved;
  drag = null;
  btn.classList.remove('dragging');
  if (!moved) return;
  const r = btn.getBoundingClientRect();
  savePos(r.left, r.top);
  justDragged = true;
  setTimeout(() => {
    justDragged = false;
  }, 60);
}

function onResize() {
  if (!btn) return;
  if (btn.style.left) {
    const r = btn.getBoundingClientRect();
    const p = applyPos(r.left, r.top);
    savePos(p.x, p.y);
  }
  positionPanel();
}

export function init() {
  if (document.getElementById('ideHdBtn')) return;
  injectCss();
  panel = createPanel({
    onRun: runFunction,
    onResult,
    onClose: closePanel,
  });
  btn = document.createElement('button');
  btn.id = 'ideHdBtn';
  btn.type = 'button';
  btn.className = 'ide-hd-btn';
  btn.title = 'Functions and project board (drag to move)';
  btn.addEventListener('click', togglePanel);
  btn.addEventListener('pointerdown', onPointerDown);
  btn.addEventListener('pointermove', onPointerMove);
  btn.addEventListener('pointerup', onPointerUp);
  btn.addEventListener('pointercancel', onPointerUp);
  document.body.appendChild(btn);
  document.body.appendChild(panel.el);
  applyColor(botColor('chathead'));
  setMood('idle');
  const saved = loadPos();
  if (saved) applyPos(saved.x, saved.y);
  clearInterval(colorTimer);
  colorTimer = setInterval(() => applyColor(randomColor()), COLOR_MS);
  document.addEventListener('mousedown', onDocDown, true);
  window.addEventListener('resize', onResize);
  initBrowserToggle();
  bubbles = createBubbles({
    getBtn: () => btn,
    isBlocked: () => !!(panel && panel.isOpen()),
  });
  bubbles.start();
}