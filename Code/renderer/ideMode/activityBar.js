import { state } from '../app_manager/appState.js';

const CSS_ID = 'ideActivityCss';
const GIT_ID = 'gitAccountBtn';

const BOOK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>';

const ENV_ICON = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><rect x="3" y="5" width="14" height="12" rx="1.5"/><path d="M3 9h14"/><path d="M7 5V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/><circle cx="10" cy="12" r="1"/><path d="M10 13v2"/></svg>';

const TOP_IDS = ['ideCsBtn', 'ideExtBtn', 'ideHistoryBtn', 'ideThemeBtn'];
const BOTTOM_IDS = [GIT_ID, 'ideReqBtn', 'ideEnvBtn'];
const MAX_TICKS = 90;

let bar = null;
let topGroup = null;
let bottomGroup = null;
let reqBtn = null;
let reqMod = null;
let envBtn = null;
let started = false;
let timer = 0;
let ticks = 0;

function injectCss() {
  if (document.getElementById(CSS_ID)) return;
  const link = document.createElement('link');
  link.id = CSS_ID;
  link.rel = 'stylesheet';
  link.href = './styles/ide-activity.css';
  document.head.appendChild(link);
}

function inIdeMode() {
  return document.body.classList.contains('ide-mode');
}

function syncReq() {
  if (!reqBtn || !reqMod) return;
  reqBtn.classList.toggle('on', !!reqMod.isOpen());
}

function syncEnv() {
  if (!envBtn) return;
  envBtn.classList.toggle('on', !!document.getElementById('envOverlay'));
}

async function toggleReq() {
  try {
    if (!reqMod) reqMod = await import('../reqLibrary.js');
    if (reqMod.isOpen()) {
      reqMod.close();
    } else {
      document.dispatchEvent(new CustomEvent('ide:close-search'));
      await reqMod.open();
    }
  } catch (err) {
    console.error('[IDE] Requirements Library failed to open:', err);
  }
  syncReq();
}

async function toggleEnv() {
  try {
    if (document.getElementById('envOverlay')) {
      const m = await import('../envManager/index.js');
      m.close();
    } else {
      document.dispatchEvent(new CustomEvent('ide:close-search'));
      const m = await import('../envManager.js');
      m.openEnvManager(state.selectedRepoPath);
    }
  } catch (err) {
    console.error('[IDE] Config files viewer failed to open:', err);
  }
  syncEnv();
}

function makeReqBtn() {
  reqBtn = document.createElement('button');
  reqBtn.id = 'ideReqBtn';
  reqBtn.type = 'button';
  reqBtn.className = 'tool-btn ide-ab-btn ide-req-btn';
  reqBtn.title = 'Requirements Library';
  reqBtn.setAttribute('aria-label', 'Requirements Library');
  reqBtn.innerHTML = BOOK_ICON;
  reqBtn.addEventListener('click', toggleReq);
}

function makeEnvBtn() {
  envBtn = document.createElement('button');
  envBtn.id = 'ideEnvBtn';
  envBtn.type = 'button';
  envBtn.className = 'tool-btn ide-ab-btn ide-env-btn';
  envBtn.title = 'Config files (.env and .gitignore)';
  envBtn.setAttribute('aria-label', 'Config files viewer');
  envBtn.innerHTML = ENV_ICON;
  envBtn.addEventListener('click', toggleEnv);
}

function build() {
  if (bar) return true;
  const body = document.querySelector('.app-body');
  if (!body) return false;
  bar = document.createElement('div');
  bar.id = 'ideActivityBar';
  bar.className = 'ide-activity';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-orientation', 'vertical');
  bar.setAttribute('aria-label', 'IDE tools');
  topGroup = document.createElement('div');
  topGroup.className = 'ide-ab-group ide-ab-top';
  bottomGroup = document.createElement('div');
  bottomGroup.className = 'ide-ab-group ide-ab-bottom';
  makeReqBtn();
  makeEnvBtn();
  bar.appendChild(topGroup);
  bar.appendChild(bottomGroup);
  body.insertBefore(bar, body.firstChild);
  return true;
}

function arrange(ids, group) {
  let cursor = group.firstChild;
  let found = 0;
  for (const id of ids) {
    const el = document.getElementById(id);
    if (!el) continue;
    found++;
    if (el === cursor) {
      cursor = cursor.nextSibling;
    } else {
      group.insertBefore(el, cursor);
    }
  }
  return found;
}

function restoreGit() {
  const g = document.getElementById(GIT_ID);
  if (!g || !bar || !bar.contains(g)) return;
  const anchor = document.getElementById('editDocignoreBtn');
  if (anchor && anchor.parentElement) anchor.insertAdjacentElement('afterend', g);
}

function ensure() {
  if (!build()) return false;
  if (reqBtn && !reqBtn.isConnected) bottomGroup.appendChild(reqBtn);
  if (envBtn && !envBtn.isConnected) bottomGroup.appendChild(envBtn);
  const ide = inIdeMode();
  if (!ide) restoreGit();
  const bottomIds = ide ? BOTTOM_IDS : BOTTOM_IDS.filter((id) => id !== GIT_ID);
  const a = arrange(TOP_IDS, topGroup);
  const b = arrange(bottomIds, bottomGroup);
  syncReq();
  syncEnv();
  return a === TOP_IDS.length && b === bottomIds.length;
}

function stop() {
  if (timer) {
    clearInterval(timer);
    timer = 0;
  }
}

function start() {
  stop();
  ticks = 0;
  ensure();
  timer = setInterval(() => {
    ticks++;
    ensure();
    if (ticks > MAX_TICKS) stop();
  }, 800);
}

function watchMode() {
  if (typeof MutationObserver !== 'function' || !document.body) return;
  let was = inIdeMode();
  const mo = new MutationObserver(() => {
    const now = inIdeMode();
    if (now && !was) start();
    if (!now && was) restoreGit();
    was = now;
  });
  mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

function run() {
  injectCss();
  start();
  watchMode();
  setInterval(() => {
    syncReq();
    syncEnv();
  }, 1000);
}

export function init() {
  if (started) return;
  started = true;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
}