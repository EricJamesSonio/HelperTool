const CSS_ID = 'ideActivityCss';
const GIT_ID = 'gitAccountBtn';
const MAP_ONLY = ['shortcutModeBtn', 'globalSeederNavbarBtn'];

const BOOK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>';

const AUTO_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><circle cx="5" cy="6" r="2.5"/><circle cx="19" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M7.5 6h9"/><path d="M6.4 8.2l4.4 7.6"/><path d="M17.6 8.2l-4.4 7.6"/></svg>';

const SHORTCUT_ICON = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><path d="M13 2L4 11h5l-2 7 9-9h-5l2-7z"/></svg>';

const TOP_IDS = ['ideCsBtn', 'ideExtBtn', 'ideHistoryBtn', 'ideThemeBtn'];
const KEEP_IDS = ['ideModeBtn', 'refreshBtn', 'ideBotsBtn'];

let bar = null;
let topGroup = null;
let bottomGroup = null;
let reqBtn = null;
let reqMod = null;
let autoBtn = null;
let started = false;

const homes = new Map();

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

function navRow() {
  return document.querySelector('.navbar-row--primary');
}

function syncReq() {
  if (!reqBtn || !reqMod) return;
  reqBtn.classList.toggle('on', !!reqMod.isOpen());
}

function syncAuto() {
  if (!autoBtn) return;
  const panel = document.getElementById('automationToolPanel');
  autoBtn.classList.toggle('on', !!(panel && panel.classList.contains('open')));
  import('../automationTool/badge.js')
    .then((m) => m.applyBadges())
    .catch(() => {});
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

function toggleAuto() {
  document.dispatchEvent(new CustomEvent('ide:close-search'));
  document.dispatchEvent(new CustomEvent('automation:toggle'));
  setTimeout(syncAuto, 250);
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

function makeAutoBtn() {
  autoBtn = document.createElement('button');
  autoBtn.id = 'ideAutoBtn';
  autoBtn.type = 'button';
  autoBtn.className = 'tool-btn ide-ab-btn ide-auto-btn';
  autoBtn.title = 'Automation tickets';
  autoBtn.setAttribute('aria-label', 'Automation tickets');
  autoBtn.innerHTML = AUTO_ICON;
  autoBtn.addEventListener('click', toggleAuto);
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
  bar.setAttribute('aria-label', 'Tools');
  topGroup = document.createElement('div');
  topGroup.className = 'ide-ab-group ide-ab-top';
  bottomGroup = document.createElement('div');
  bottomGroup.className = 'ide-ab-group ide-ab-bottom';
  makeReqBtn();
  makeAutoBtn();
  bar.appendChild(topGroup);
  bar.appendChild(bottomGroup);
  body.insertBefore(bar, body.firstChild);
  return true;
}

function isTarget(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.tagName !== 'BUTTON' && el.getAttribute('role') !== 'button') return false;
  return KEEP_IDS.indexOf(el.id) === -1;
}

function navTargets(withMapOnly) {
  const row = navRow();
  const out = [];
  if (!row) return out;
  if (withMapOnly) {
    for (const id of MAP_ONLY) {
      const el = document.getElementById(id);
      if (el && el.parentNode && !bar.contains(el)) out.push(el);
    }
  }
  for (const sec of Array.from(row.children)) {
    if (sec.classList.contains('search-section') || sec.classList.contains('center')) continue;
    if (sec.querySelector(':scope > #viewModeBtn')) continue;
    if (isTarget(sec)) {
      out.push(sec);
      continue;
    }
    for (const el of Array.from(sec.children)) {
      if (isTarget(el)) out.push(el);
    }
  }
  return out;
}

function ensureIcon(el) {
  if (el.id !== 'shortcutModeBtn') return;
  if (el.querySelector('svg')) return;
  el.insertAdjacentHTML('afterbegin', SHORTCUT_ICON);
}

function stash(el) {
  if (homes.has(el) || !el.parentNode) return;
  const ph = document.createComment('ide-ab');
  el.parentNode.insertBefore(ph, el);
  homes.set(el, ph);
  ensureIcon(el);
}

function restore(el) {
  const ph = homes.get(el);
  homes.delete(el);
  if (ph && ph.parentNode) ph.parentNode.replaceChild(el, ph);
}

function place(els, group) {
  let cursor = group.firstChild;
  for (const el of els) {
    if (!el) continue;
    if (el === cursor) {
      cursor = cursor.nextSibling;
    } else {
      group.insertBefore(el, cursor);
    }
  }
}

function topEls() {
  return TOP_IDS.map((id) => document.getElementById(id)).filter(Boolean);
}

function bottomEls(targets) {
  const git = document.getElementById(GIT_ID);
  const doc = document.getElementById('editDocignoreBtn');
  const server = document.getElementById('serverBtn');
  const client = document.getElementById('clientBtn');
  const extras = document.getElementById('shortcutExtras');
  const keep = new Set([reqBtn, autoBtn, git, doc, server, client, extras]);
  const out = [];
  for (const el of Array.from(bottomGroup.children)) {
    if (!keep.has(el)) out.push(el);
  }
  for (const el of targets) {
    if (!keep.has(el) && out.indexOf(el) === -1) out.push(el);
  }
  out.push(reqBtn);
  if (server) out.push(server);
  if (client) out.push(client);
  if (extras) out.push(extras);
  if (doc) out.push(doc);
  out.push(autoBtn);
  if (git) out.push(git);
  return out;
}

function ensure() {
  if (!build()) return;
  const ide = inIdeMode();
  if (ide) {
    for (const id of MAP_ONLY) {
      const el = document.getElementById(id);
      if (el && homes.has(el)) restore(el);
    }
  }
  const targets = navTargets(!ide);
  for (const el of targets) stash(el);
  place(topEls(), topGroup);
  place(bottomEls(targets), bottomGroup);
  syncReq();
  syncAuto();
}

function watchMode() {
  if (typeof MutationObserver !== 'function' || !document.body) return;
  let was = inIdeMode();
  const mo = new MutationObserver(() => {
    const now = inIdeMode();
    if (now === was) return;
    was = now;
    ensure();
  });
  mo.observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

let ensureTimer = 0;

function scheduleEnsure() {
  if (ensureTimer) return;
  ensureTimer = setTimeout(() => {
    ensureTimer = 0;
    ensure();
  }, 80);
}

function watchNav() {
  if (typeof MutationObserver !== 'function') return;
  const row = navRow();
  if (row) new MutationObserver(scheduleEnsure).observe(row, { childList: true, subtree: true });
  const body = document.querySelector('.app-body');
  if (body) new MutationObserver(scheduleEnsure).observe(body, { childList: true });
}

function run() {
  injectCss();
  ensure();
  watchMode();
  watchNav();
  setInterval(ensure, 3000);
}

export function init() {
  if (started) return;
  started = true;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
}