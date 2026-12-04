import { createPanel } from './panel.js';
import { runFunction } from './actions.js';
import { init as initBrowserToggle } from './browserToggle.js';
import { createBot, botColor } from '../../automationTool/pixelBot.js';

let btn = null;
let panel = null;
let flashTimer = 0;
let mood = '';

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

function setMood(next) {
  if (!btn || mood === next) return;
  mood = next;
  btn.replaceChildren(createBot('chathead', next, 36));
}

function baseMood() {
  return panel && panel.isOpen() ? 'active' : 'idle';
}

function syncButton() {
  if (!btn || !panel) return;
  btn.classList.toggle('open', panel.isOpen());
  setMood(baseMood());
}

function closePanel() {
  if (!panel) return;
  panel.close();
  syncButton();
}

function togglePanel() {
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
  btn.title = 'Functions and project board';
  btn.style.setProperty('--bot', botColor('chathead'));
  btn.addEventListener('click', togglePanel);
  document.body.appendChild(btn);
  document.body.appendChild(panel.el);
  setMood('idle');
  document.addEventListener('mousedown', onDocDown, true);
  initBrowserToggle();
}