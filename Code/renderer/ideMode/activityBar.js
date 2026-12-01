const CSS_ID = 'ideActivityCss';

const BOOK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>';

const TOP_IDS = ['ideCsBtn', 'ideExtBtn', 'ideReqBtn', 'ideHistoryBtn'];
const BOTTOM_IDS = ['ideThemeBtn'];
const MAX_TICKS = 90;

let bar = null;
let topGroup = null;
let bottomGroup = null;
let reqBtn = null;
let reqMod = null;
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

function syncReq() {
  if (!reqBtn || !reqMod) return;
  reqBtn.classList.toggle('on', !!reqMod.isOpen());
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

function ensure() {
  if (!build()) return false;
  const a = arrange(TOP_IDS, topGroup);
  const b = arrange(BOTTOM_IDS, bottomGroup);
  syncReq();
  return a === TOP_IDS.length && b === BOTTOM_IDS.length;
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
  let was = document.body.classList.contains('ide-mode');
  const mo = new MutationObserver(() => {
    const now = document.body.classList.contains('ide-mode');
    if (now && !was) start();
    was = now;
  });
  mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

function run() {
  injectCss();
  start();
  watchMode();
  setInterval(syncReq, 1000);
}

export function init() {
  if (started) return;
  started = true;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
}