const CSS_ID = 'ideActivityCss';
const GIT_ID = 'gitAccountBtn';
const DOCIGNORE_ID = 'editDocignoreBtn';

const BOOK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>';

const TOP_IDS = ['ideCsBtn', 'ideExtBtn', 'ideHistoryBtn', 'ideThemeBtn'];
const KEEP_IDS = ['ideModeBtn', 'refreshBtn'];

let bar = null;
let topGroup = null;
let bottomGroup = null;
let reqBtn = null;
let reqMod = null;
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

function navRight() {
  return document.querySelector('.navbar-row--primary .navbar-section.right');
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

function isTarget(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.tagName !== 'BUTTON' && el.getAttribute('role') !== 'button') return false;
  return KEEP_IDS.indexOf(el.id) === -1;
}

function navTargets() {
  const row = navRow();
  const out = [];
  if (!row) return out;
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

function stash(el) {
  if (homes.has(el) || !el.parentNode) return;
  const ph = document.createComment('ide-ab');
  el.parentNode.insertBefore(ph, el);
  homes.set(el, ph);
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
  const keep = new Set([reqBtn, git]);
  const out = [];
  for (const el of Array.from(bottomGroup.children)) {
    if (!keep.has(el)) out.push(el);
  }
  for (const el of targets) {
    if (!keep.has(el) && out.indexOf(el) === -1) out.push(el);
  }
  out.push(reqBtn);
  if (git) out.push(git);
  return out;
}

function restoreAll() {
  if (!bar) return;
  for (const pair of Array.from(homes)) {
    const el = pair[0];
    const ph = pair[1];
    if (ph.parentNode) ph.parentNode.replaceChild(el, ph);
  }
  homes.clear();
  const right = navRight();
  if (!right) return;
  for (const el of Array.from(bottomGroup.children)) {
    if (el === reqBtn) continue;
    if (el.id === GIT_ID) {
      const anchor = document.getElementById(DOCIGNORE_ID);
      if (anchor && right.contains(anchor)) {
        anchor.insertAdjacentElement('afterend', el);
        continue;
      }
    }
    const ide = document.getElementById('ideModeBtn');
    if (ide && ide.parentNode === right) right.insertBefore(el, ide);
    else right.appendChild(el);
  }
}

function ensure() {
  if (!build()) return;
  if (!inIdeMode()) {
    restoreAll();
    place(topEls(), topGroup);
    syncReq();
    return;
  }
  const targets = navTargets();
  for (const el of targets) stash(el);
  place(topEls(), topGroup);
  place(bottomEls(targets), bottomGroup);
  syncReq();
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

function run() {
  injectCss();
  ensure();
  watchMode();
  setInterval(ensure, 1000);
}

export function init() {
  if (started) return;
  started = true;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run);
  else run();
}