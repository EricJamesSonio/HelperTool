import { highlightRange, langFor, langLabel, esc, pathKey } from './highlight.js';
import { fileIcon } from './fileIcons.js';
import * as diffPane from './diffPane.js';
import * as minimap from './minimap.js';
import * as mediaViewer from './mediaViewer.js';
import { state } from '../app_manager/appState.js';
import { confirmDialog } from '../utils/confirmDialog.js';
import * as ext from './extensions/index.js';
import * as fmt from './extensions/formatter.js';
import * as runners from './extensions/runners.js';
import * as lineMarks from './lineMarks.js';
import { renderMarkdown } from './markdownPreview.js';
const repoStash = new Map();

document.addEventListener('repo:closed', (e) => {
  const p = e && e.detail && e.detail.repoPath;
  if (p) repoStash.delete(normRepo(p));
});

function swapInTabs(entry) {
  closeFind(true);
  clearPulse();
  tabs = entry.tabs;
  activePath = null;
  els.ta.value = '';
  lines = [''];
  textChanged = true;
  rendered.from = -1;
  rendered.to = -1;
  showTab(null);
  const keep = entry.active && tabs.some((t) => t.path === entry.active) ? entry.active : null;
  const want = keep || (tabs.length ? tabs[tabs.length - 1].path : null);
  if (want) {
    activate(want, false);
  } else {
    renderTabs();
    notify();
  }
}

export function switchRepoCached() {
  if (!els) return Promise.resolve();
  persistNow();
  const prevKey = sessRepo;
  if (prevKey && tabs.length) repoStash.set(prevKey, { tabs: tabs, active: activePath });
  else if (prevKey) repoStash.delete(prevKey);
  const nextKey = state.selectedRepoPath ? normRepo(state.selectedRepoPath) : null;
  const entry = nextKey ? repoStash.get(nextKey) : null;
  const reuse = !!(entry && entry.tabs.length);
  suspendSave = true;
  try {
    if (reuse) {
      repoStash.delete(nextKey);
      sessRepo = nextKey;
      swapInTabs(entry);
    } else {
      resetTabs();
    }
  } finally {
    suspendSave = false;
  }
  if (reuse) {
    scheduleSave();
    return Promise.resolve();
  }
  return restoreSession();
}

const SEV_CLS = { error: 'e', warning: 'w', info: 'i' };
const SEV_LABEL = { error: 'Error', warning: 'Warning', info: 'Info' };
const SEV_ICON = { error: '\u2297', warning: '\u26A0', info: '\u24D8' };
const SEV_RANK = { error: 3, warning: 2, info: 1 };
const INLINE_MAX = 140;
const OPEN_JS = ['(', '[', String.fromCharCode(123)];
const OPEN_PY = OPEN_JS.concat([':']);

function worstDiag(arr) {
  let best = arr[0];
  for (const d of arr) {
    if (SEV_RANK[d.sev] > SEV_RANK[best.sev]) best = d;
  }
  return best;
}

let diag = { list: [], byLine: new Map(), lineCount: 0 };
let tipDiag = null;
let tipRaf = 0;
let tipX = 0;
let tipY = 0;
let problemsOpen = false;

function buildDiagIndex(list) {
  const byLine = new Map();
  for (const d of list) {
    let a = byLine.get(d.line);
    if (!a) {
      a = [];
      byLine.set(d.line, a);
    }
    a.push(d);
  }
  for (const a of byLine.values()) a.sort((x, y) => x.col - y.col);
  return byLine;
}

function diagHtml(from, to) {
  if (!diag.list.length) return '';
  const parts = [];
  for (let i = from; i <= to; i++) {
    const arr = diag.byLine.get(i + 1);
    if (!arr) {
      parts.push('<span class="ide-dl"></span>');
      continue;
    }
    const line = lines[i] || '';
    let out = '';
    if (line.length) {
      let pos = 0;
      for (const d of arr) {
        const s = Math.min(d.col, line.length - 1);
        if (s < pos) continue;
        let e = Math.min(line.length, s + Math.max(1, d.len));
        if (e <= s) e = Math.min(line.length, s + 1);
        out += esc(line.slice(pos, s)) + '<span class="ide-dg ide-dg-' + SEV_CLS[d.sev] + '">' + esc(line.slice(s, e)) + '</span>';
        pos = e;
      }
      out += esc(line.slice(pos));
    }
    const top = worstDiag(arr);
    let msg = top.msg.length > INLINE_MAX ? top.msg.slice(0, INLINE_MAX - 1) + '\u2026' : top.msg;
    if (arr.length > 1) msg += '  (+' + (arr.length - 1) + ' more)';
    out += '<span class="ide-dm ide-dm-' + SEV_CLS[top.sev] + '">' + SEV_ICON[top.sev] + ' ' + esc(msg) + '</span>';
    parts.push('<span class="ide-dl ide-dl-' + SEV_CLS[top.sev] + '">' + out + '</span>');
  }
  return parts.join('');
}

function renderProblemsList() {
  if (!els) return;
  const total = diag.list.length;
  els.pbList.innerHTML = total
    ? diag.list.slice(0, 200).map((d, i) =>
      '<div class="ide-pb-row" data-i="' + i + '">' +
        '<span class="ide-pb-sev ' + SEV_CLS[d.sev] + '"></span>' +
        '<span class="ide-pb-msg">' + esc(d.msg) + '</span>' +
        '<span class="ide-pb-src">' + esc(d.src || '') + '</span>' +
        '<span class="ide-pb-loc">[' + d.line + ':' + (d.col + 1) + ']</span>' +
      '</div>'
    ).join('')
    : '<div class="ide-pb-empty">No problems detected in this file.</div>';
  els.pbTitle.textContent = 'Problems' + (total ? ' (' + total + ')' : '');
  const head = els.problems.querySelector('.ide-pb-head');
  if (head && !head.querySelector('.ide-pb-copy')) {
    const cb = document.createElement('button');
    cb.type = 'button';
    cb.className = 'ide-pb-copy';
    cb.textContent = 'Copy all';
    cb.title = 'Copy all problems to the clipboard';
    const closeBtn = head.querySelector('.ide-pb-x');
    if (closeBtn) head.insertBefore(cb, closeBtn);
    else head.appendChild(cb);
  }
}

function setProblemsOpen(on) {
  problemsOpen = !!on;
  els.problems.hidden = !problemsOpen;
  els.stProb.classList.toggle('open', problemsOpen);
  if (problemsOpen) renderProblemsList();
}

const WL_KEY = 'helpertool-ide-wl-collapsed';
let wlSelKey = '';

function wlKey(d) {
  return d.line + ':' + d.col + ':' + d.msg;
}

function centerWlRow(row) {
  const list = row ? row.closest('.ide-wl-list') : null;
  if (!list) return;
  const lr = list.getBoundingClientRect();
  const rr = row.getBoundingClientRect();
  const delta = rr.top - lr.top - (lr.height / 2 - rr.height / 2);
  const max = Math.max(0, list.scrollHeight - list.clientHeight);
  const top = Math.max(0, Math.min(max, list.scrollTop + delta));
  if (Math.abs(top - list.scrollTop) > 1) list.scrollTo({ top, behavior: 'smooth' });
}

function markWlSel(center) {
  if (!wl || wl.hidden || wlCollapsed) return;
  let found = null;
  wl.querySelectorAll('.ide-wl-row').forEach((r) => {
    const d = diag.list[Number(r.dataset.i)];
    const on = !!d && wlKey(d) === wlSelKey;
    r.classList.toggle('sel', on);
    if (on) found = r;
  });
  if (center && found) centerWlRow(found);
}

function syncWlToCaret(line) {
  if (!diag.list.length) {
    if (wlSelKey) {
      wlSelKey = '';
      markWlSel(false);
    }
    return;
  }
  const cur = diag.list.find((d) => wlKey(d) === wlSelKey);
  if (cur && cur.line === line) return;
  const hit = diag.list.find((d) => d.line === line);
  const key = hit ? wlKey(hit) : '';
  if (key === wlSelKey) return;
  wlSelKey = key;
  markWlSel(true);
}

let wl = null;
let wlCollapsed = false;
try {
  wlCollapsed = localStorage.getItem(WL_KEY) === '1';
} catch (_) {
  wlCollapsed = false;
}

function onWlClick(e) {
  if (e.target.closest('[data-wl="copy"]')) {
    e.stopPropagation();
    copyProblemsText();
    return;
  }
  if (e.target.closest('[data-wl="toggle"]')) {
    wlCollapsed = !wlCollapsed;
    try { localStorage.setItem(WL_KEY, wlCollapsed ? '1' : '0'); } catch (_) {}
    renderWarnList();
    return;
  }
  const row = e.target.closest('.ide-wl-row');
  if (!row) return;
  const d = diag.list[Number(row.dataset.i)];
  if (!d) return;
  wlSelKey = wlKey(d);
  markWlSel(true);
  gotoDiag(d);
}

function ensureWl() {
  if (wl || !els) return wl;
  wl = document.createElement('div');
  wl.className = 'ide-wl';
  wl.hidden = true;
  wl.addEventListener('click', onWlClick);
  wl.addEventListener('mousedown', (e) => e.stopPropagation());
  wl.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  const host = els.ta.parentElement || els.codewrap;
  host.appendChild(wl);
  return wl;
}

function renderWarnList() {
  const box = ensureWl();
  if (!box) return;
  const tab = activeTab();
  const total = diag.list.length;
  if (!isText(tab) || !total) {
    wlSelKey = '';
    box.hidden = true;
    return;
  }
  box.hidden = false;
  let e = 0;
  let w = 0;
  let n = 0;
  for (const d of diag.list) {
    if (d.sev === 'error') e++;
    else if (d.sev === 'warning') w++;
    else n++;
  }
  const counts =
    (e ? '<span class="ide-wl-c e">\u2297 ' + e + '</span>' : '') +
    (w ? '<span class="ide-wl-c w">\u26A0 ' + w + '</span>' : '') +
    (n ? '<span class="ide-wl-c i">\u24D8 ' + n + '</span>' : '');
  const head =
    '<div class="ide-wl-head" data-wl="toggle" title="Click to ' + (wlCollapsed ? 'expand' : 'collapse') + '">' +
      '<span class="ide-wl-chev">' + (wlCollapsed ? '\u25B8' : '\u25BE') + '</span>' +
      '<span class="ide-wl-title">Problems</span>' +
      counts +
      '<button type="button" class="ide-wl-copy" data-wl="copy" title="Copy all problems to the clipboard">Copy all</button>' +
    '</div>';
  box.classList.toggle('collapsed', wlCollapsed);
  if (wlCollapsed) {
    box.innerHTML = head;
    return;
  }
  const prev = box.querySelector('.ide-wl-list');
  const keep = prev ? prev.scrollTop : 0;
  const rows = diag.list.slice(0, 200).map((d, i) =>
    '<div class="ide-wl-row' + (wlKey(d) === wlSelKey ? ' sel' : '') + '" data-i="' + i + '" title="' + attr(d.msg) + '">' +
      '<span class="ide-wl-ln">' + d.line + '</span>' +
      '<span class="ide-wl-sev ' + SEV_CLS[d.sev] + '">' + SEV_ICON[d.sev] + '</span>' +
      '<span class="ide-wl-msg">' + esc(d.msg) + '</span>' +
    '</div>'
  ).join('');
  box.innerHTML = head + '<div class="ide-wl-list">' + rows + '</div>';
  const list = box.querySelector('.ide-wl-list');
  if (list) list.scrollTop = keep;
}
function updateProblemsUi() {
  if (!els) return;
  renderWarnList();
  const tab = activeTab();
  const show = isText(tab) && ext.handles(tab.name);
  els.stProb.hidden = !show;
  if (!show) {
    if (problemsOpen) setProblemsOpen(false);
    return;
  }
  let e = 0;
  let w = 0;
  let n = 0;
  for (const d of diag.list) {
    if (d.sev === 'error') e++;
    else if (d.sev === 'warning') w++;
    else n++;
  }
  els.stProb.innerHTML =
    '<span class="ide-pc e' + (e ? ' has' : '') + '">\u2297 ' + e + '</span>' +
    '<span class="ide-pc w' + (w ? ' has' : '') + '">\u26A0 ' + w + '</span>' +
    (n ? '<span class="ide-pc i has">\u24D8 ' + n + '</span>' : '');
  els.stProb.title = e + ' error(s), ' + w + ' warning(s), ' + n + ' info. Click to toggle the Problems list (F8: next problem)';
  if (problemsOpen) renderProblemsList();
}

function setDiags(list, quiet) {
  const arr = Array.isArray(list) ? list.slice() : [];
  arr.sort((a, b) => (a.line - b.line) || (a.col - b.col));
  const had = diag.list.length > 0;
  diag = { list: arr, byLine: buildDiagIndex(arr), lineCount: lines.length };
  updateProblemsUi();
  hideTip();
  if (!quiet && (had || arr.length)) invalidate();
}

function queueDiag(delay) {
  const tab = activeTab();
  if (!isText(tab)) return;
  const path = tab.path;
  ext.analyze(path, tab.name, () => els.ta.value, delay, (list) => {
    if (activePath !== path) return;
    if (!isText(activeTab())) return;
    setDiags(list || []);
  });
}

function gotoDiag(d) {
  const tab = activeTab();
  if (!isText(tab) || !d) return;
  const starts = lineStartsOf(els.ta.value);
  const ln = Math.min(Math.max(1, d.line), starts.length) - 1;
  const col = Math.max(0, d.col);
  const off = starts[ln] + col;
  try { els.ta.setSelectionRange(off, off); } catch (_) {}
  revealMatch(ln, col, d.len, true);
  startPulse(ln, col, d.len);
  els.ta.focus({ preventScroll: true });
  scheduleCursor();
}

function stepDiag(dir) {
  if (!diag.list.length) return;
  const starts = lineStartsOf(els.ta.value);
  const caret = els.ta.selectionStart;
  const offs = diag.list.map((d) => (starts[Math.min(d.line, starts.length) - 1] || 0) + d.col);
  let pick = -1;
  if (dir > 0) {
    for (let i = 0; i < offs.length; i++) {
      if (offs[i] > caret) {
        pick = i;
        break;
      }
    }
    if (pick < 0) pick = 0;
  } else {
    for (let i = offs.length - 1; i >= 0; i--) {
      if (offs[i] < caret) {
        pick = i;
        break;
      }
    }
    if (pick < 0) pick = offs.length - 1;
  }
  gotoDiag(diag.list[pick]);
}

function onDiagKey(e) {
  if (e.key !== 'F8' || e.ctrlKey || e.altKey || e.metaKey) return;
  e.preventDefault();
  stepDiag(e.shiftKey ? -1 : 1);
}

function diagAt(x, y) {
  if (!diag.list.length) return null;
  const ta = els.ta;
  const r = ta.getBoundingClientRect();
  const px = x - r.left + curX() - 12;
  const py = y - r.top + ta.scrollTop - PAD;
  if (px < 0 || py < 0) return null;
  const line = Math.floor(py / LH) + 1;
  const col = Math.floor(px / charWidth());
  const arr = diag.byLine.get(line);
  if (!arr) return null;
  for (const d of arr) {
    if (col >= d.col && col < d.col + Math.max(1, d.len)) return d;
  }
  return null;
}

function hideTip() {
  tipDiag = null;
  if (els && els.tip) els.tip.hidden = true;
}

function onTaMove(e) {
  if (!diag.list.length) {
    if (tipDiag) hideTip();
    return;
  }
  tipX = e.clientX;
  tipY = e.clientY;
  if (tipRaf) return;
  tipRaf = requestAnimationFrame(() => {
    tipRaf = 0;
    const d = diagAt(tipX, tipY);
    if (!d) {
      hideTip();
      return;
    }
    if (d !== tipDiag) {
      tipDiag = d;
      els.tip.className = 'ide-diag-tip ide-tip-' + SEV_CLS[d.sev];
      els.tip.innerHTML =
        '<div class="ide-tip-head">' +
          '<span class="ide-tip-sev ' + SEV_CLS[d.sev] + '">' + SEV_ICON[d.sev] + ' ' + SEV_LABEL[d.sev] + '</span>' +
          (d.src ? '<span class="ide-tip-src">' + esc(d.src) + '</span>' : '') +
          '<span class="ide-tip-loc">Ln ' + d.line + ', Col ' + (d.col + 1) + '</span>' +
        '</div>' +
        '<div class="ide-tip-msg">' + esc(d.msg) + '</div>';
    }
    els.tip.hidden = false;
    const er = els.editor.getBoundingClientRect();
    const x = Math.max(4, Math.min(tipX - er.left + 14, er.width - 450));
    els.tip.style.left = x + 'px';
    els.tip.style.top = (tipY - er.top + 20) + 'px';
  });
}

function onProblemsClick(e) {
  if (e.target.closest('.ide-pb-copy')) {
    copyProblemsText();
    return;
  }
  if (e.target.closest('.ide-pb-x')) {
    setProblemsOpen(false);
    return;
  }
  const row = e.target.closest('.ide-pb-row');
  if (!row) return;
  gotoDiag(diag.list[Number(row.dataset.i)]);
}

const LH = 20;
const PAD = 8;
const BUF = 25;
const MAX_CHARS = 2000000;
const MAX_MATCHES = 10000;
const PULSE_MS = 2000;
const SESS_KEY = 'helpertool-ide-session:';
const SAVE_GAP = 600;
const DRAFT_MAX_FILE = 1000000;
const DRAFT_MAX_TOTAL = 3000000;
const BINARY_EXT = new Set('png jpg jpeg gif webp bmp ico icns pdf zip gz tgz rar 7z exe dll so dylib node wasm mp3 mp4 mov avi mkv webm woff woff2 ttf otf eot db sqlite bin class jar'.split(' '));

const FS = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">';
const I_UP = FS + '<path d="M3.5 10L8 5.5 12.5 10"/></svg>';
const I_DOWN = FS + '<path d="M3.5 6L8 10.5 12.5 6"/></svg>';
const I_X = FS + '<path d="M4 4l8 8M12 4l-8 8"/></svg>';
const I_CHEV = FS + '<path d="M6 3.5L10.5 8 6 12.5"/></svg>';

const TEMPLATE =
'<div class="ide-tabs"></div>' +
'<div class="ide-crumbs"></div>' +
'<div class="ide-editor">' +
  '<div class="ide-welcome">' +
    '<div class="ide-welcome-home">' +
      '<div class="ide-welcome-logo">&lt;/&gt;</div>' +
      '<div class="ide-welcome-title">ES Code IDE</div>' +
      '<div class="ide-welcome-msg">Open a file from the explorer to start editing.</div>' +
      '<div class="ide-welcome-grid">' +
        '<div class="ide-wk"><span>Save file</span><span class="ide-wk-keys"><kbd>Ctrl</kbd><kbd>S</kbd></span></div>' +
        '<div class="ide-wk"><span>Find in file</span><span class="ide-wk-keys"><kbd>Ctrl</kbd><kbd>F</kbd></span></div>' +
        '<div class="ide-wk"><span>Replace in file</span><span class="ide-wk-keys"><kbd>Ctrl</kbd><kbd>H</kbd></span></div>' +
        '<div class="ide-wk"><span>Search codebase</span><span class="ide-wk-keys"><kbd>F2</kbd></span></div>' +
        '<div class="ide-wk"><span>Next problem</span><span class="ide-wk-keys"><kbd>F8</kbd></span></div>' +
        '<div class="ide-wk"><span>Close tab</span><span class="ide-wk-keys"><kbd>Ctrl</kbd><kbd>W</kbd></span></div>' +
      '</div>' +
      '<div class="ide-welcome-foot">Images, video, audio and PDF files open right here too.</div>' +
    '</div>' +
    '<div class="ide-notice" hidden></div>' +
  '</div>' +
  '<div class="ide-find" hidden>' +
    '<button type="button" class="ide-find-btn ide-find-tog" data-f="toggle" title="Toggle Replace (Ctrl+H)">' + I_CHEV + '</button>' +
    '<div class="ide-find-rows">' +
      '<div class="ide-find-row">' +
        '<input class="ide-find-in" type="text" placeholder="Find" spellcheck="false" autocomplete="off" />' +
        '<button type="button" class="ide-find-btn ide-find-cs" data-f="case" title="Match Case (Alt+C)">Aa</button>' +
        '<span class="ide-find-count"></span>' +
        '<button type="button" class="ide-find-btn" data-f="prev" title="Previous Match (Shift+Enter)">' + I_UP + '</button>' +
        '<button type="button" class="ide-find-btn" data-f="next" title="Next Match (Enter)">' + I_DOWN + '</button>' +
        '<button type="button" class="ide-find-btn" data-f="close" title="Close (Escape)">' + I_X + '</button>' +
      '</div>' +
      '<div class="ide-find-row ide-find-rrow" hidden>' +
        '<input class="ide-find-in ide-rep-in" type="text" placeholder="Replace" spellcheck="false" autocomplete="off" />' +
        '<button type="button" class="ide-find-btn ide-find-txt" data-f="replace" title="Replace (Enter)">Replace</button>' +
        '<button type="button" class="ide-find-btn ide-find-txt" data-f="replaceall" title="Replace All (Ctrl+Alt+Enter)">All</button>' +
      '</div>' +
    '</div>' +
  '</div>' +
  '<div class="ide-md-preview" hidden></div>' +
  '<div class="ide-dv" hidden></div>' +
  '<div class="ide-media" hidden></div>' +
  '<div class="ide-codewrap" hidden>' +
    '<div class="ide-gutter"><pre class="ide-gutter-inner"></pre></div>' +
    '<div class="ide-code">' +
      '<div class="ide-diag-layer"><pre class="ide-diag-inner"></pre></div>' +
      '<div class="ide-find-layer"><pre class="ide-find-inner"></pre></div>' +
      '<div class="ide-hl"><pre class="ide-hl-inner"></pre></div>' +
      '<textarea class="ide-ta" wrap="off" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off"></textarea>' +
    '</div>' +
    '<div class="ide-minimap"></div>' +
  '</div>' +
  '<div class="ide-diag-tip" hidden></div>' +
'</div>' +
'<div class="ide-problems" hidden>' +
  '<div class="ide-pb-head">' +
    '<span class="ide-pb-title">Problems</span>' +
    '<span class="ide-pb-hint">F8 next problem, Shift+F8 previous</span>' +
    '<button type="button" class="ide-pb-x" title="Close">' + I_X + '</button>' +
  '</div>' +
  '<div class="ide-pb-list"></div>' +
'</div>' +
'<div class="ide-status">' +
  '<span class="ide-st-msg"></span>' +
  '<span class="ide-st-spacer"></span>' +
  '<span class="ide-st-item ide-st-problems" hidden></span>' +
  '<span class="ide-st-item ide-st-pos"></span>' +
  '<span class="ide-st-item">Spaces: 2</span>' +
  '<span class="ide-st-item">UTF-8</span>' +
  '<span class="ide-st-item ide-st-eol"></span>' +
  '<span class="ide-st-item ide-st-lang"></span>' +
'</div>';

let tabs = [];
let activePath = null;
let els = null;
let onChange = null;
let lang = 'plain';
let lines = [''];
let textChanged = true;
let tabSwitched = false;
let rendered = { from: -1, to: -1 };
let rafId = 0;
let cursorRaf = 0;
let flashTimer = 0;
let charW = 0;
let pulse = null;
let pulseTimer = 0;
let sessRepo = null;
let suspendSave = false;
let saveTimer = 0;
let find = { open: false, repOpen: false, q: '', cs: false, matches: [], idx: -1, byLine: new Map() };

function attr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function normRepo(p) {
  return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function activeTab() {
  return tabs.find((t) => t.path === activePath) || null;
}

function isText(tab) {
  return !!tab && !tab.kind && !tab.media && !tab.loading && !tab.notice;
}

function isMarkdown(tab) {
  return !!tab && /\.(?:md|markdown|mdown|mkd|csv|tsv)$/i.test(tab.name || '');
}

function makeTab(path, name, media) {
  return {
    path,
    key: pathKey(path),
    name,
    media,
    content: '',
    saved: '',
    eol: '\n',
    dirty: false,
    loading: !media,
    notice: null,
    scrollTop: 0,
    scrollLeft: 0,
    selStart: 0,
    selEnd: 0,
    hist: null,
    markdownPreview: /\.(?:md|markdown|mdown|mkd|csv|tsv)$/i.test(name || ''),
  };
}

function notify() {
  if (!suspendSave) scheduleSave();
  if (!onChange) return;
  const list = tabs.filter((t) => !t.kind).map((t) => ({ path: t.path, name: t.name, dirty: !!t.dirty }));
  const act = activeTab();
  const actPath = act ? (act.kind ? act.filePath : act.path) : null;
  onChange(list, actPath);
}

function schedule() {
  if (!rafId) rafId = requestAnimationFrame(render);
}

function scheduleCursor() {
  if (!cursorRaf) cursorRaf = requestAnimationFrame(updateCursor);
}

function invalidate() {
  rendered.from = -1;
  rendered.to = -1;
  schedule();
}

function flash(msg, ms) {
  els.msg.textContent = msg;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { els.msg.textContent = ''; }, ms || 2000);
}

function scheduleSave() {
  if (suspendSave || !sessRepo) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistNow, SAVE_GAP);
}

function hashStr(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return h;
}

function savedHashOf(tab) {
  if (!tab._hs || tab._hs.s !== tab.saved) tab._hs = { s: tab.saved, h: hashStr(tab.saved) };
  return tab._hs.h;
}

function persistNow() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  if (suspendSave || !els || !sessRepo) return;
  saveViewState();
  let budget = DRAFT_MAX_TOTAL;
  const list = tabs.filter((t) => !t.kind).map((t) => {
    const item = {
      path: t.path,
      scrollTop: t.scrollTop || 0,
      scrollLeft: t.scrollLeft || 0,
      selStart: t.selStart || 0,
      selEnd: t.selEnd || 0,
    };
    if (isText(t) && t.dirty && typeof t.content === 'string' && t.content.length <= DRAFT_MAX_FILE && t.content.length <= budget) {
      budget -= t.content.length;
      item.draft = t.content;
      item.base = savedHashOf(t);
    }
    return item;
  });
  const act = activeTab();
  const payload = { v: 1, active: act ? (act.kind ? act.filePath : act.path) : null, tabs: list };
  try {
    localStorage.setItem(SESS_KEY + sessRepo, JSON.stringify(payload));
  } catch (_) {
    try {
      payload.tabs = list.map((it) => ({
        path: it.path,
        scrollTop: it.scrollTop,
        scrollLeft: it.scrollLeft,
        selStart: it.selStart,
        selEnd: it.selEnd,
      }));
      localStorage.setItem(SESS_KEY + sessRepo, JSON.stringify(payload));
    } catch (_) {}
  }
}

function relParts(p) {
  const n = p.replace(/\\/g, '/');
  const r = (state.selectedRepoPath || '').replace(/\\/g, '/');
  const rel = r && n.toLowerCase().indexOf(r.toLowerCase() + '/') === 0 ? n.slice(r.length + 1) : n;
  return rel.split('/').filter(Boolean);
}

function lineStartsOf(text) {
  const a = [0];
  let i = -1;
  for (;;) {
    i = text.indexOf('\n', i + 1);
    if (i === -1) break;
    a.push(i + 1);
  }
  return a;
}

function charWidth() {
  if (charW) return charW;
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = '13px ' + (getComputedStyle(els.ta).fontFamily || 'monospace');
  charW = ctx.measureText('MMMMMMMMMM').width / 10 || 7.8;
  return charW;
}

function renderCrumbs(tab) {
  if (!tab) {
    els.crumbPath.innerHTML = '';
    updateRunbar(null);
    return;
  }
  els.crumbPath.innerHTML = relParts(tab.filePath || tab.path)
    .map((part, i, arr) => '<span class="ide-crumb' + (i === arr.length - 1 ? ' last' : '') + '">' + esc(part) + '</span>')
    .join('<span class="ide-crumb-sep"></span>');
  updateRunbar(tab);
}
const RB_BUG = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 6.5h6V10a3 3 0 0 1-6 0z"/><path d="M6 4l2-2 2 2"/><path d="M5 8H2.5M11 8h2.5M5.5 11.5L3.5 13M10.5 11.5l2 1.5"/></svg>';
const RB_PLAY = '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><path d="M4.5 2.8v10.4a.6.6 0 0 0 .92.5l8-5.2a.6.6 0 0 0 0-1l-8-5.2a.6.6 0 0 0-.92.5z"/></svg>';
const RUNBAR_HTML =
  '<div class="ide-runbar" hidden>' +
    '<button type="button" class="ide-rb-btn dbg" data-rb="debug" title="Check this file strictly with the active extensions">' + RB_BUG + 'Debug</button>' +
    '<button type="button" class="ide-rb-btn run" data-rb="run" title="Save and run this file in the terminal">' + RB_PLAY + 'Run</button>' +
  '</div>';

function updateRunbar(tab) {
  if (!els || !els.runbar) return;
  const ok = isText(tab);
  const runner = ok ? runners.runnerFor(tab.name) : null;
  const canDbg = ok && ext.supports(tab.name);
  els.runbar.hidden = !(runner || canDbg);
  els.dbgBtn.hidden = !canDbg;
  els.runBtn.hidden = !runner;
  if (runner) els.runBtn.title = 'Save and run ' + tab.name + ' in the terminal (' + runner.label + ')';
}

function debugActive() {
  const tab = activeTab();
  if (!isText(tab)) return;
  ext.noteFile(tab.name);
  if (!ext.handles(tab.name)) {
    flash(ext.supports(tab.name)
      ? 'The extension for this file type is turned off. Open Extensions (F3) to enable it.'
      : 'No extension supports this file type', 4000);
    return;
  }
  const path = tab.path;
  els.dbgBtn.classList.add('busy');
  flash('Debug: checking ' + tab.name + '...', 4000);
  ext.analyze(path, tab.name, () => els.ta.value, 0, (list) => {
    els.dbgBtn.classList.remove('busy');
    if (activePath !== path || !isText(activeTab())) return;
    const arr = Array.isArray(list) ? list : [];
    setDiags(arr);
    if (!arr.length) {
      flash('Debug: no problems found in ' + tab.name, 3500);
      return;
    }
    let e = 0;
    let w = 0;
    let n = 0;
    for (const d of arr) {
      if (d.sev === 'error') e++;
      else if (d.sev === 'warning') w++;
      else n++;
    }
    setProblemsOpen(true);
    gotoDiag(diag.list.find((d) => d.sev === 'error') || diag.list[0]);
    flash('Debug: ' + e + ' error(s), ' + w + ' warning(s), ' + n + ' info', 5000);
  });
}

async function runActive() {
  const tab = activeTab();
  if (!isText(tab)) return;
  const runner = runners.runnerFor(tab.name);
  if (!runner) {
    flash('This file type cannot be run', 3000);
    return;
  }
  if (tab.dirty || els.ta.value !== tab.saved) await save();
  if (activeTab() !== tab) return;
  if (els.ta.value !== tab.saved) {
    flash('Save failed, not running', 3000);
    return;
  }
  document.dispatchEvent(new CustomEvent('ide:run-file', { detail: { path: tab.path, name: tab.name } }));
  flash('Running ' + tab.name + ' in the terminal', 2500);
}

function onRunbarClick(e) {
  const b = e.target.closest('[data-rb]');
  if (!b) return;
  if (b.dataset.rb === 'debug') debugActive();
  else if (b.dataset.rb === 'run') runActive();
}

function tabIcon(t) {
  if (t.kind === 'diff') return '<span class="ide-fi" style="color:var(--accent)">+-</span>';
  if (t.kind === 'view') return '<span class="ide-fi" style="color:var(--purple)">@</span>';
  return fileIcon(t.name);
}

function renderTabs() {
  const counts = new Map();
  for (const t of tabs) {
    if (!t.kind) counts.set(t.name, (counts.get(t.name) || 0) + 1);
  }
  els.tabs.innerHTML = tabs.map((t) => {
    let dir = '';
    if (!t.kind && counts.get(t.name) > 1) {
      const parts = relParts(t.path);
      if (parts.length > 1) dir = '<span class="ide-tab-dir">' + esc(parts[parts.length - 2]) + '</span>';
    }
    const title = t.kind ? t.filePath + (t.kind === 'diff' ? ' (diff)' : ' (history)') : t.path;
    return '<div class="ide-tab' + (t.path === activePath ? ' active' : '') + (t.kind ? ' ide-tab-pane' : '') + '" data-path="' + attr(t.path) + '" title="' + attr(title) + '">' +
      tabIcon(t) +
      '<span class="ide-tab-name">' + esc(t.name) + '</span>' +
      dir +
      '<span class="ide-tab-x' + (t.dirty ? ' dirty' : '') + '"></span>' +
    '</div>';
  }).join('');
  const a = els.tabs.querySelector('.ide-tab.active');
  if (a) a.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  document.dispatchEvent(new CustomEvent('ide:tabs-rendered'));
}

function syncTransform() {
  const ta = els.ta;
  const x = curX();
  const y = Math.max(0, rendered.from) * LH + PAD - ta.scrollTop;
  const tr = 'translate(' + (-x) + 'px,' + y + 'px)';
  els.hlInner.style.transform = tr;
  els.findInner.style.transform = tr;
  els.diagInner.style.transform = tr;
  if (guideInner) guideInner.style.transform = tr;
  els.gutterInner.style.transform = 'translateY(' + y + 'px)';
  lineMarks.sync(ta, () => {
    const t = activeTab();
    return isText(t) ? { path: t.path, saved: t.saved } : null;
  }, Math.max(0, rendered.from), rendered.to, y);
  updateHs();
}

function clearPulse() {
  clearTimeout(pulseTimer);
  pulseTimer = 0;
  pulse = null;
}

function startPulse(line, col, len) {
  clearPulse();
  if (!len) return;
  pulse = { line, col, len, t0: Date.now() };
  pulseTimer = setTimeout(() => {
    pulseTimer = 0;
    pulse = null;
    invalidate();
  }, PULSE_MS);
  invalidate();
}

function computeMatches(src) {
  const m = [];
  const byLine = new Map();
  if (find.open && find.q) {
    const q = find.cs ? find.q : find.q.toLowerCase();
    for (let i = 0; i < src.length && m.length < MAX_MATCHES; i++) {
      const hay = find.cs ? src[i] : src[i].toLowerCase();
      let p = hay.indexOf(q);
      while (p !== -1 && m.length < MAX_MATCHES) {
        const hit = { line: i, col: p };
        m.push(hit);
        let arr = byLine.get(i);
        if (!arr) {
          arr = [];
          byLine.set(i, arr);
        }
        arr.push(hit);
        p = hay.indexOf(q, p + Math.max(1, q.length));
      }
    }
  }
  find.matches = m;
  find.byLine = byLine;
  if (!m.length) find.idx = -1;
  else if (find.idx >= m.length) find.idx = m.length - 1;
  else if (find.idx < 0) find.idx = 0;
  updateFindCount();
}

function overlayHtml(from, to) {
  const flen = find.open ? find.q.length : 0;
  const cur = find.matches[find.idx];
  const parts = [];
  for (let i = from; i <= to; i++) {
    const line = lines[i];
    const ranges = [];
    if (pulse && pulse.line === i && pulse.col < line.length) {
      const elapsed = Math.min(PULSE_MS, Date.now() - pulse.t0);
      ranges.push({
        s: pulse.col,
        e: Math.min(line.length, pulse.col + pulse.len),
        cls: 'ide-pulse',
        st: ' style="animation-delay:-' + elapsed + 'ms"',
      });
    }
    const hits = flen ? find.byLine.get(i) : null;
    if (hits) {
      for (const h of hits) {
        ranges.push({ s: h.col, e: h.col + flen, cls: 'ide-fm' + (h === cur ? ' cur' : ''), st: '' });
      }
    }
    if (!ranges.length) {
      parts.push(esc(line));
      continue;
    }
    ranges.sort((a, b) => a.s - b.s);
    let out = '';
    let pos = 0;
    for (const r of ranges) {
      if (r.s < pos) continue;
      out += esc(line.slice(pos, r.s));
      out += '<span class="' + r.cls + '"' + r.st + '>' + esc(line.slice(r.s, r.e)) + '</span>';
      pos = r.e;
    }
    out += esc(line.slice(pos));
    parts.push(out);
  }
  return parts.join('\n');
}

function updateFindCount() {
  const n = find.matches.length;
  let label = '';
  if (find.q) label = n ? (find.idx + 1) + ' of ' + n + (n >= MAX_MATCHES ? '+' : '') : 'No results';
  els.findCount.textContent = label;
  els.find.classList.toggle('empty', !!find.q && !n);
}

let guideInner = null;
let guideUnitFor = null;
let guideUnit = 2;

function ensureGuides() {
  if (guideInner || !els) return;
  const code = els.ta.parentElement;
  const layer = document.createElement('div');
  layer.className = 'ide-guide-layer';
  const pre = document.createElement('pre');
  pre.className = 'ide-guide-inner';
  layer.appendChild(pre);
  code.insertBefore(layer, code.firstChild);
  guideInner = pre;
}

function indentCols(line) {
  let c = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line.charCodeAt(i);
    if (ch === 32) c++;
    else if (ch === 9) c += 4 - (c % 4);
    else return c;
  }
  return -1;
}

function detectGuideUnit() {
  if (guideUnitFor === lines) return guideUnit;
  guideUnitFor = lines;
  let four = true;
  let any = false;
  const n = Math.min(lines.length, 500);
  for (let i = 0; i < n; i++) {
    const c = indentCols(lines[i]);
    if (c > 0) {
      any = true;
      if (c % 4 !== 0) {
        four = false;
        break;
      }
    }
  }
  guideUnit = any && four ? 4 : 2;
  return guideUnit;
}

function neighborIndent(i, step) {
  let j = i + step;
  for (let k = 0; k < 60 && j >= 0 && j < lines.length; k++) {
    const c = indentCols(lines[j]);
    if (c >= 0) return c;
    j += step;
  }
  return 0;
}

function guidesHtml(from, to) {
  const u = detectGuideUnit();
  const parts = [];
  for (let i = from; i <= to; i++) {
    let c = indentCols(lines[i] || '');
    if (c < 0) c = Math.min(neighborIndent(i, -1), neighborIndent(i, 1));
    parts.push(c > 0 ? '<span class="ide-ig" style="width:' + c + 'ch"></span>' : '');
  }
  guideInner.style.setProperty('--u', String(u));
  return parts.join('\n');
}
function render() {
  rafId = 0;
  const tab = activeTab();
  if (!tab || tab.kind || tab.media || tab.loading || tab.notice || els.codewrap.hidden) return;
  const ta = els.ta;
  let forced = false;
  if (textChanged) {
    textChanged = false;
    forced = true;
    const fresh = tabSwitched;
    const text = ta.value;
    tab.content = text;
    const d = text !== tab.saved;
    if (d !== tab.dirty) {
      tab.dirty = d;
      renderTabs();
      notify();
    }
    lines = text.split('\n');
    minimap.setContent(lines, lang, tabSwitched);
    tabSwitched = false;
    els.codewrap.style.setProperty('--digits', String(Math.max(3, String(lines.length).length)));
    if (find.open) computeMatches(lines);
    if (diag.list.length && diag.lineCount !== lines.length) {
      diag = { list: [], byLine: new Map(), lineCount: lines.length };
      updateProblemsUi();
    }
    queueDiag(fresh ? 40 : 650);
  }
  const top = ta.scrollTop;
  const h = ta.clientHeight || 600;
  const last = lines.length - 1;
  const vFrom = Math.max(0, Math.floor((top - PAD) / LH));
  const vTo = Math.min(last, Math.ceil((top + h - PAD) / LH));
  if (forced || vFrom < rendered.from || vTo > rendered.to) {
    const from = Math.max(0, vFrom - BUF);
    const to = Math.min(last, vTo + BUF);
    els.hlInner.innerHTML = highlightRange(lines, from, to, lang);
    const wantOverlay = (find.open && !!find.q) || !!pulse;
    els.findInner.innerHTML = wantOverlay ? overlayHtml(from, to) : '';
    els.diagInner.innerHTML = diagHtml(from, to);
    ensureGuides();
    guideInner.innerHTML = guidesHtml(from, to);
    let nums = '';
    for (let i = from; i <= to; i++) {
      const arr = diag.list.length ? diag.byLine.get(i + 1) : null;
      if (arr) nums += '<span class="ide-gn ide-gn-' + SEV_CLS[worstDiag(arr).sev] + '">' + (i + 1) + '</span>';
      else nums += String(i + 1);
      if (i < to) nums += '\n';
    }
    els.gutterInner.innerHTML = nums;
    rendered.from = from;
    rendered.to = to;
  }
  syncTransform();
}

function updateCursor() {
  cursorRaf = 0;
  scheduleSave();
  const tab = activeTab();
  if (!tab || tab.kind || tab.media || tab.loading || tab.notice) {
    if (!tab || !tab.media) els.pos.textContent = '';
    return;
  }
  const ta = els.ta;
  const v = ta.value;
  const pos = ta.selectionStart;
  let line = 1;
  let idx = -1;
  for (;;) {
    idx = v.indexOf('\n', idx + 1);
    if (idx === -1 || idx >= pos) break;
    line++;
  }
  const ls = pos === 0 ? 0 : v.lastIndexOf('\n', pos - 1) + 1;
  const sel = ta.selectionEnd - pos;
  els.pos.textContent = 'Ln ' + line + ', Col ' + (pos - ls + 1) + (sel > 0 ? ' (' + sel + ' selected)' : '');
  syncWlToCaret(line);
}

function updateStatus(tab) {
  if (tab && tab.media) {
    els.lang.textContent = mediaViewer.labelFor(tab.media);
    els.eol.textContent = '';
    els.pos.textContent = '';
    return;
  }
  els.lang.textContent = tab ? langLabel(tab.fileName || tab.name) : '';
  els.eol.textContent = tab && !tab.kind && !tab.notice && !tab.loading ? (tab.eol === '\r\n' ? 'CRLF' : 'LF') : '';
  if (!tab || tab.kind || tab.notice || tab.loading) els.pos.textContent = '';
}

function saveViewState() {
  const cur = activeTab();
  if (!cur || cur.kind || cur.media || cur.loading || cur.notice) return;
  cur.content = els.ta.value;
  cur.dirty = cur.content !== cur.saved;
  cur.scrollTop = els.ta.scrollTop;
  cur.scrollLeft = els.ta.scrollLeft;
  cur.selStart = els.ta.selectionStart;
  cur.selEnd = els.ta.selectionEnd;
}

function showTab(tab, focus) {
  clearPulse();
  setDiags([], true);
  const isPane = !!tab && !!tab.kind;
  const isMedia = !!tab && !isPane && !!tab.media;
  const showCode = !!tab && !isPane && !isMedia && !tab.loading && !tab.notice;
  const isMd = showCode && isMarkdown(tab);
  const previewMd = isMd && !!tab.markdownPreview;
  els.mdToggle.hidden = !isMd;
  els.mdToggle.textContent = previewMd ? 'Source' : 'Preview';
  els.mdToggle.title = previewMd ? 'Show Markdown source' : 'Preview Markdown';
  els.mdPreview.hidden = !previewMd;
  els.codewrap.hidden = !showCode || previewMd;
  els.mdPreview.innerHTML = previewMd ? renderMarkdown(tab.content, tab.path) : '';
  els.dv.hidden = !isPane;
  els.media.hidden = !isMedia;
  els.welcome.hidden = showCode || isPane || isMedia;
  els.home.hidden = !!tab;
  els.notice.hidden = !tab || isPane || isMedia;
  if (!isPane) diffPane.hide();
  if (!isMedia) mediaViewer.hide();
  if (tab && !showCode && !isPane && !isMedia) els.notice.textContent = tab.loading ? 'Loading...' : tab.notice;
  renderCrumbs(tab);
  if (isPane) {
    closeFind(true);
    diffPane.show(tab);
    updateStatus(tab);
    return;
  }
  if (isMedia) {
    closeFind(true);
    updateStatus(tab);
    mediaViewer.show({ path: tab.path, name: tab.name, kind: tab.media });
    return;
  }
  if (!showCode) {
    els.mdPreview.innerHTML = '';
    closeFind(true);
    updateStatus(tab);
    return;
  }
  lang = langFor(tab.name);
  els.hlInner.dataset.lang = lang;
  els.ta.value = tab.content;
  if (!tab.hist) tab.hist = histNew(tab);
  wireHist();
  textChanged = true;
  tabSwitched = true;
  rendered.from = -1;
  rendered.to = -1;
  els.ta.scrollTop = tab.scrollTop;
  els.ta.scrollLeft = tab.scrollLeft;
  try { els.ta.setSelectionRange(tab.selStart, tab.selEnd); } catch (_) {}
  render();
  if (focus) els.ta.focus({ preventScroll: true });
  updateStatus(tab);
  scheduleCursor();
}

function setMarkdownPreview(preview) {
  const tab = activeTab();
  if (!isText(tab) || !isMarkdown(tab)) return;
  if (preview) {
    saveViewState();
    closeFind(true);
    tab.markdownPreview = true;
  } else {
    tab.markdownPreview = false;
  }
  showTab(tab, !preview);
}

function activate(path, focus) {
  const want = focus !== false;
  const tab = tabs.find((t) => t.path === path);
  if (!tab) return;
  document.dispatchEvent(new CustomEvent('ide:file-activate'));
  if (path === activePath) {
    if (want && isText(tab)) els.ta.focus({ preventScroll: true });
    return;
  }
  saveViewState();
  activePath = path;
  showTab(tab, want);
  renderTabs();
  notify();
}

async function loadTab(tab) {
  const fileExt = tab.name.split('.').pop().toLowerCase();
  if (BINARY_EXT.has(fileExt)) {
    tab.notice = 'Binary file - preview is not available.';
  } else {
    try {
      const res = await window.electronAPI.readFile(tab.path);
      if (!res || !res.success) {
        tab.notice = 'Cannot open file: ' + ((res && res.error) || 'unknown error');
      } else if (res.content.length > MAX_CHARS) {
        tab.notice = 'File is too large for the built-in editor (' + Math.round(res.content.length / 1024) + ' KB).';
      } else if (res.content.indexOf('\u0000') !== -1) {
        tab.notice = 'Binary file - preview is not available.';
      } else {
        tab.eol = res.content.indexOf('\r\n') !== -1 ? '\r\n' : '\n';
        tab.content = tab.eol === '\r\n' ? res.content.replace(/\r\n/g, '\n') : res.content;
        tab.saved = tab.content;
        const draftFits = typeof tab.draft === 'string'
          && typeof tab.draftBase === 'number'
          && tab.draftBase === hashStr(tab.saved)
          && tab.draft !== tab.saved;
        if (draftFits) {
          tab.content = tab.draft;
          tab.dirty = true;
        }
      }
    } catch (err) {
      tab.notice = 'Cannot open file: ' + (err && err.message ? err.message : String(err));
    }
  }
  tab.draft = null;
  tab.draftBase = null;
  tab.loading = false;
  const want = tab.wantFocus === true;
  tab.wantFocus = false;
  if (tabs.includes(tab) && activePath === tab.path) showTab(tab, want);
}

export async function openFile(path) {
  if (!els || !path) return;
  const key = pathKey(path);
  let tab = tabs.find((t) => t.key === key);
  if (tab) {
    activate(tab.path);
    return;
  }
  const name = path.split(/[\\/]/).pop();
  const media = mediaViewer.mediaKind(name);
  if (!media) ext.noteFile(name);
  tab = makeTab(path, name, media);
  tab.wantFocus = true;
  tabs.push(tab);
  activate(tab.path);
  if (!media) await loadTab(tab);
}

function openPane(kind, spec) {
  if (!els || !spec || !spec.filePath) return;
  const fileName = String(spec.filePath).split(/[\\/]/).pop();
  const key = kind + '|' + (spec.leftHash || '') + '|' + (spec.rightHash || '') + '|' + pathKey(spec.filePath);
  let tab = tabs.find((t) => t.key === key);
  if (tab) {
    activate(tab.path);
    return;
  }
  const short = String(spec.rightHash || '').slice(0, 7);
  const name = kind === 'diff' ? fileName + ' (' + short + ')' : fileName + ' @ ' + short;
  tab = {
    path: key,
    key,
    kind,
    spec,
    filePath: spec.filePath,
    fileName,
    name,
    dirty: false,
    content: '',
    saved: '',
    eol: '\n',
    loading: false,
    notice: null,
    scrollTop: 0,
    scrollLeft: 0,
    selStart: 0,
    selEnd: 0,
  };
  tabs.push(tab);
  activate(tab.path);
}

export function openDiff(spec) {
  openPane('diff', spec);
}

export function openView(spec) {
  openPane('view', spec);
}

export async function openAt(path, line, col, len) {
  await openFile(path);
  const tab = activeTab();
  if (!tab || tab.kind || tab.media || tab.key !== pathKey(path) || tab.loading || tab.notice) return;
  const ta = els.ta;
  const starts = lineStartsOf(ta.value);
  const ln = Math.min(Math.max(1, line || 1), starts.length) - 1;
  const c = Math.max(0, col || 0);
  const l = Math.max(0, len || 0);
  const off = starts[ln] + c;
  try { ta.setSelectionRange(off, off); } catch (_) {}
  revealMatch(ln, c, l, true);
  startPulse(ln, c, l);
  ta.focus({ preventScroll: true });
  invalidate();
  scheduleCursor();
}

export async function closeTab(path) {
  const key = pathKey(path);
  const i = tabs.findIndex((t) => t.key === key);
  if (i < 0) return;
  const tab = tabs[i];
  if (tab.path === activePath) saveViewState();
  if (tab.dirty) {
    const ok = await confirmDialog('Discard unsaved changes to <b>' + esc(tab.name) + '</b>?');
    if (!ok) return;
  }
  const idx = tabs.indexOf(tab);
  if (idx < 0) return;
  tabs.splice(idx, 1);
  if (activePath === tab.path) {
    const next = tabs[idx] || tabs[idx - 1] || null;
    activePath = null;
    if (next) {
      activate(next.path);
    } else {
      showTab(null);
      renderTabs();
      notify();
    }
  } else {
    renderTabs();
    notify();
  }
}

export function resetTabs() {
  if (!els) return;
  closeFind(true);
  clearPulse();
  tabs = [];
  activePath = null;
  els.ta.value = '';
  lines = [''];
  textChanged = true;
  rendered.from = -1;
  rendered.to = -1;
  showTab(null);
  renderTabs();
  notify();
}

export async function clearAll() {
  if (!els || !tabs.length) return;
  saveViewState();
  const dirty = tabs.filter((t) => t.dirty);
  if (dirty.length) {
    const ok = await confirmDialog('Discard unsaved changes in <b>' + dirty.length + '</b> file(s) and close all open files?');
    if (!ok) return;
  }
  resetTabs();
}

export function getSelectedText() {
  if (!els || els.codewrap.hidden) return '';
  const ta = els.ta;
  const s = ta.value.slice(ta.selectionStart, ta.selectionEnd);
  return s && s.indexOf('\n') === -1 && s.length <= 120 ? s.trim() : '';
}

export function isDirty(path) {
  const key = pathKey(path);
  const tab = tabs.find((t) => t.key === key);
  if (!tab || tab.kind) return false;
  if (tab.path === activePath && isText(tab)) return els.ta.value !== tab.saved;
  return !!tab.dirty;
}
export function getUnsavedFiles() {
  if (!els) return [];
  saveViewState();
  return tabs
    .filter((t) => !t.kind && !t.media && !t.loading && !t.notice && t.dirty)
    .map((t) => ({ path: t.path, name: t.name, saved: t.saved, content: t.content }));
}
export function discardTab(path) {
  if (!els || !path) return false;
  const key = pathKey(path);
  const tab = tabs.find((t) => t.key === key);
  if (!tab || tab.kind || tab.media || tab.loading || tab.notice) return false;
  const isActive = tab.path === activePath;
  if (isActive) {
    tab.scrollTop = els.ta.scrollTop;
    tab.scrollLeft = els.ta.scrollLeft;
  }
  tab.content = tab.saved;
  tab.dirty = false;
  tab.hist = null;
  tab.selStart = Math.min(tab.selStart || 0, tab.saved.length);
  tab.selEnd = Math.min(tab.selEnd || 0, tab.saved.length);
  if (isActive) showTab(tab, false);
  renderTabs();
  notify();
  return true;
}

export async function saveTab(path) {
  if (!els || !path) return false;
  const key = pathKey(path);
  const tab = tabs.find((t) => t.key === key);
  if (!tab || tab.kind || tab.media) return false;
  if (tab.path === activePath) {
    await save();
    return !tab.dirty;
  }
  const text = tab.content;
  const out = tab.eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text;
  let res;
  try {
    res = await window.electronAPI.writeFile(tab.path, out);
  } catch (err) {
    res = { success: false };
  }
  if (!res || !res.success) return false;
  if (tab.saved !== text) {
    document.dispatchEvent(new CustomEvent('ide:history-add', {
      detail: { type: 'edit', path: tab.path, before: tab.saved, after: text, eol: tab.eol },
    }));
  }
  tab.saved = text;
  tab.dirty = false;
  renderTabs();
  notify();
  return true;
}

export async function reloadFromDisk(path) {
  if (!els || !path) return;
  const key = pathKey(path);
  const tab = tabs.find((t) => t.key === key);
  if (!isText(tab)) return;
  if (isDirty(path)) return;
  let res = null;
  try {
    res = await window.electronAPI.readFile(tab.path);
  } catch (_) {
    res = null;
  }
  if (!res || !res.success || typeof res.content !== 'string') return;
  if (isDirty(path)) return;
  const eol = res.content.indexOf('\r\n') !== -1 ? '\r\n' : '\n';
  const content = eol === '\r\n' ? res.content.replace(/\r\n/g, '\n') : res.content;
  if (content === tab.saved) return;
  const isActive = tab.path === activePath;
  if (isActive) saveViewState();
  tab.eol = eol;
  tab.content = content;
  tab.saved = content;
  tab.dirty = false;
  tab.hist = null;
  if (isActive) showTab(tab, false);
  renderTabs();
  notify();
}

async function restoreTabs(data) {
  const created = [];
  for (const st of data.tabs.slice(0, 40)) {
    if (!st || typeof st.path !== 'string') continue;
    const key = pathKey(st.path);
    if (tabs.some((t) => t.key === key)) continue;
    const name = st.path.split(/[\\/]/).pop();
    const tab = makeTab(st.path, name, mediaViewer.mediaKind(name));
    tab.scrollTop = Number(st.scrollTop) || 0;
    tab.scrollLeft = Number(st.scrollLeft) || 0;
    tab.selStart = Number(st.selStart) || 0;
    tab.selEnd = Number(st.selEnd) || 0;
    if (typeof st.draft === 'string' && !tab.media) {
      tab.draft = st.draft;
      tab.draftBase = typeof st.base === 'number' ? st.base : null;
    }
    tabs.push(tab);
    created.push(tab);
  }
  if (!created.length) return;
  const want = data.active ? pathKey(data.active) : '';
  const first = tabs.find((t) => t.key === want) || created[created.length - 1];
  activate(first.path, false);
  await Promise.all(created.filter((t) => !t.media).map(loadTab));
  const dead = created.filter((t) => t.notice && t.notice.indexOf('Cannot open file') === 0);
  if (!dead.length) {
    renderTabs();
    notify();
    return;
  }
  for (const t of dead) {
    const i = tabs.indexOf(t);
    if (i >= 0) tabs.splice(i, 1);
  }
  if (!tabs.some((t) => t.path === activePath)) {
    activePath = null;
    const next = tabs[tabs.length - 1];
    if (next) {
      activate(next.path, false);
    } else {
      showTab(null);
      renderTabs();
      notify();
    }
  } else {
    renderTabs();
    notify();
  }
}

export async function restoreSession() {
  if (!els) return;
  const repo = state.selectedRepoPath;
  sessRepo = repo ? normRepo(repo) : null;
  if (!sessRepo || tabs.length) return;
  let data = null;
  try {
    data = JSON.parse(localStorage.getItem(SESS_KEY + sessRepo) || 'null');
  } catch (_) {
    data = null;
  }
  if (!data || !Array.isArray(data.tabs) || !data.tabs.length) return;
  suspendSave = true;
  try {
    await restoreTabs(data);
  } finally {
    suspendSave = false;
    scheduleSave();
  }
}

export async function switchRepo() {
  if (!els) return;
  persistNow();
  suspendSave = true;
  try {
    resetTabs();
  } finally {
    suspendSave = false;
  }
  await restoreSession();
}

async function save() {
  const tab = activeTab();
  if (!isText(tab)) return;
  if (ext.formatOnSave() && fmt.canFormat(tab.name)) formatBuffer(tab);
  const text = els.ta.value;
  const before = tab.saved;
  const out = tab.eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text;
  let res;
  try {
    res = await window.electronAPI.writeFile(tab.path, out);
  } catch (err) {
    res = { success: false, error: err && err.message ? err.message : String(err) };
  }
  if (res && res.success) {
    if (before !== text) {
      document.dispatchEvent(new CustomEvent('ide:history-add', {
        detail: { type: 'edit', path: tab.path, before, after: text, eol: tab.eol },
      }));
    }
    tab.content = text;
    tab.saved = text;
    tab.dirty = false;
    textChanged = true;
    renderTabs();
    notify();
    schedule();
    flash('Saved ' + tab.name);
  } else {
    flash('Save failed: ' + ((res && res.error) || 'unknown error'));
  }
}

function revealMatch(line, col, len, center) {
  const ta = els.ta;
  const h = ta.clientHeight || 600;
  const y = line * LH + PAD;
  if (center || y < ta.scrollTop + LH || y + LH > ta.scrollTop + h - LH) {
    ta.scrollTop = Math.max(0, y - Math.floor(h / 2));
  }
  const cw = charWidth();
  const x = col * cw;
  const w = ta.clientWidth || 800;
  if (x < ta.scrollLeft || x + len * cw > ta.scrollLeft + w - 60) {
    ta.scrollLeft = Math.max(0, x - 80);
  }
  syncTransform();
  schedule();
}

function jumpToCurrent() {
  const hit = find.matches[find.idx];
  if (!hit) {
    invalidate();
    return;
  }
  const text = els.ta.value;
  const starts = lineStartsOf(text);
  const off = starts[hit.line] + hit.col;
  try { els.ta.setSelectionRange(off, off + find.q.length); } catch (_) {}
  revealMatch(hit.line, hit.col, find.q.length, false);
  invalidate();
  scheduleCursor();
}

function stepMatch(dir) {
  if (!find.open || !find.matches.length) return;
  find.idx = (find.idx + dir + find.matches.length) % find.matches.length;
  updateFindCount();
  jumpToCurrent();
}

function runFind(fromCursor) {
  const text = els.ta.value;
  find.q = els.findIn.value;
  computeMatches(text.split('\n'));
  if (!find.matches.length) {
    updateFindCount();
    invalidate();
    return;
  }
  let pick = 0;
  if (fromCursor) {
    const starts = lineStartsOf(text);
    const pos = els.ta.selectionStart;
    for (let i = 0; i < find.matches.length; i++) {
      const h = find.matches[i];
      if (starts[h.line] + h.col >= pos) {
        pick = i;
        break;
      }
    }
  }
  find.idx = pick;
  updateFindCount();
  jumpToCurrent();
}

function setRepOpen(on) {
  find.repOpen = !!on;
  els.repRow.hidden = !on;
  els.findTog.classList.toggle('open', !!on);
}

function openFind(withReplace) {
  const tab = activeTab();
  if (!isText(tab) || els.codewrap.hidden) return;
  const ta = els.ta;
  const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
  if (sel && sel.indexOf('\n') === -1 && sel.length <= 200) els.findIn.value = sel;
  find.open = true;
  els.find.hidden = false;
  if (withReplace) setRepOpen(true);
  els.findIn.focus();
  els.findIn.select();
  runFind(true);
}

function closeFind(silent) {
  if (!els) return;
  const was = find.open;
  find.open = false;
  find.matches = [];
  find.byLine = new Map();
  find.idx = -1;
  els.find.hidden = true;
  if (was) invalidate();
  if (!silent && !els.codewrap.hidden) els.ta.focus({ preventScroll: true });
}

function toggleCase() {
  find.cs = !find.cs;
  els.findCs.classList.toggle('on', find.cs);
  runFind(true);
}

function replaceAllText(text, q, rep, cs) {
  if (!q) return { out: text, n: 0 };
  const hay = cs ? text : text.toLowerCase();
  const needle = cs ? q : q.toLowerCase();
  let out = '';
  let pos = 0;
  let n = 0;
  for (;;) {
    const i = hay.indexOf(needle, pos);
    if (i === -1) break;
    out += text.slice(pos, i) + rep;
    pos = i + needle.length;
    n++;
  }
  out += text.slice(pos);
  return { out, n };
}

function replaceOne() {
  const tab = activeTab();
  if (!isText(tab) || !find.q) return;
  if (!find.matches.length) {
    runFind(true);
    return;
  }
  const hit = find.matches[find.idx];
  if (!hit) return;
  const text = els.ta.value;
  const starts = lineStartsOf(text);
  const off = starts[hit.line] + hit.col;
  const seg = text.slice(off, off + find.q.length);
  const same = find.cs ? seg === find.q : seg.toLowerCase() === find.q.toLowerCase();
  if (!same) {
    runFind(true);
    return;
  }
  const keep = document.activeElement;
  try { els.ta.setSelectionRange(off, off + find.q.length); } catch (_) {}
  exec(els.repIn.value);
  if (keep && keep !== els.ta && typeof keep.focus === 'function') keep.focus();
  runFind(true);
}

function replaceAll() {
  const tab = activeTab();
  if (!isText(tab) || !find.q) return;
  const ta = els.ta;
  const text = ta.value;
  const res = replaceAllText(text, find.q, els.repIn.value, find.cs);
  if (!res.n) {
    flash('No results to replace');
    return;
  }
  const out = res.out;
  const keep = document.activeElement;
  const st = ta.scrollTop;
  const sl = ta.scrollLeft;
  const caret = ta.selectionStart;
  try { ta.setSelectionRange(0, text.length); } catch (_) {}
  exec(out);
  ta.scrollTop = st;
  ta.scrollLeft = sl;
  try { ta.setSelectionRange(Math.min(caret, out.length), Math.min(caret, out.length)); } catch (_) {}
  if (keep && keep !== ta && typeof keep.focus === 'function') keep.focus();
  runFind(true);
  flash('Replaced ' + res.n + ' occurrence' + (res.n === 1 ? '' : 's'));
}

function onFindKey(e) {
  e.stopPropagation();
  const key = e.key;
  const mod = e.ctrlKey || e.metaKey;
  const inRep = e.target === els.repIn;
  if (mod && e.altKey && key === 'Enter') {
    e.preventDefault();
    replaceAll();
    return;
  }
  if (key === 'Enter' || key === 'F3') {
    e.preventDefault();
    if (inRep && key === 'Enter') {
      replaceOne();
      return;
    }
    stepMatch(e.shiftKey ? -1 : 1);
    return;
  }
  if (key === 'Escape') {
    e.preventDefault();
    closeFind(false);
    return;
  }
  if (e.altKey && key.toLowerCase() === 'c') {
    e.preventDefault();
    toggleCase();
    return;
  }
  if (mod && key.toLowerCase() === 'f') {
    e.preventDefault();
    els.findIn.focus();
    els.findIn.select();
    return;
  }
  if (mod && !e.shiftKey && key.toLowerCase() === 'h') {
    e.preventDefault();
    setRepOpen(true);
    els.repIn.focus();
    els.repIn.select();
    return;
  }
  if (mod && !e.shiftKey && key.toLowerCase() === 's') {
    e.preventDefault();
    save();
  }
}

function onFindClick(e) {
  const btn = e.target.closest('.ide-find-btn');
  if (!btn) return;
  const f = btn.dataset.f;
  if (f === 'next') stepMatch(1);
  else if (f === 'prev') stepMatch(-1);
  else if (f === 'close') closeFind(false);
  else if (f === 'case') toggleCase();
  else if (f === 'toggle') setRepOpen(!find.repOpen);
  else if (f === 'replace') replaceOne();
  else if (f === 'replaceall') replaceAll();
}

function exec(text) {
  els.ta.focus();
  document.execCommand('insertText', false, text);
}

function indent(outdent) {
  const ta = els.ta;
  const v = ta.value;
  const s = ta.selectionStart;
  const e = ta.selectionEnd;
  if (s === e && !outdent) {
    exec('  ');
    return;
  }
  const bs = s === 0 ? 0 : v.lastIndexOf('\n', s - 1) + 1;
  const eEff = e > s && v[e - 1] === '\n' ? e - 1 : e;
  let be = v.indexOf('\n', eEff);
  if (be === -1) be = v.length;
  const block = v.slice(bs, be);
  const out = block.split('\n').map((l) => (outdent ? l.replace(/^ {1,2}|^\t/, '') : '  ' + l)).join('\n');
  ta.setSelectionRange(bs, be);
  exec(out);
  ta.setSelectionRange(bs, bs + out.length);
}

const HIST_MAX = 400;
const HIST_GAP = 700;
let histWired = false;

function histNew(tab) {
  return { stack: [{ v: tab.content, s: tab.selStart || 0, e: tab.selEnd || 0 }], idx: 0, t: 0, pre: null };
}

function wireHist() {
  if (histWired || !els) return;
  histWired = true;
  els.ta.addEventListener('beforeinput', () => {
    const tab = activeTab();
    if (!isText(tab) || !tab.hist) return;
    tab.hist.pre = { s: els.ta.selectionStart, e: els.ta.selectionEnd };
  });
}

function histRecord() {
  const tab = activeTab();
  if (!isText(tab)) return;
  if (!tab.hist) tab.hist = histNew(tab);
  const h = tab.hist;
  const ta = els.ta;
  const v = ta.value;
  const cur = h.stack[h.idx];
  if (cur && cur.v === v) return;
  const now = Date.now();
  h.stack.length = h.idx + 1;
  const snap = { v, s: ta.selectionStart, e: ta.selectionEnd };
  if (h.idx > 0 && now - h.t < HIST_GAP) {
    h.stack[h.idx] = snap;
  } else {
    if (h.pre && cur) {
      cur.s = h.pre.s;
      cur.e = h.pre.e;
    }
    h.stack.push(snap);
    if (h.stack.length > HIST_MAX) h.stack.shift();
    h.idx = h.stack.length - 1;
  }
  h.t = now;
  h.pre = null;
}

function histApply(snap) {
  const ta = els.ta;
  const st = ta.scrollTop;
  const sl = ta.scrollLeft;
  ta.value = snap.v;
  try { ta.setSelectionRange(snap.s, snap.e); } catch (_) {}
  ta.scrollTop = st;
  ta.scrollLeft = sl;
  textChanged = true;
  schedule();
  scheduleCursor();
  const before = snap.v.slice(0, snap.s);
  const line = before.split('\n').length - 1;
  const col = snap.s - (before.lastIndexOf('\n') + 1);
  revealMatch(line, col, 0, false);
}

function histStep(dir) {
  const tab = activeTab();
  if (!isText(tab)) return;
  if (!tab.hist) tab.hist = histNew(tab);
  histRecord();
  const h = tab.hist;
  const next = h.idx + dir;
  if (next < 0 || next >= h.stack.length) {
    flash(dir < 0 ? 'Nothing to undo' : 'Nothing to redo');
    return;
  }
  h.idx = next;
  h.t = 0;
  h.pre = null;
  histApply(h.stack[next]);
}

const PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
const CLOSERS = ')]}';

function lineBlock(v, s, e) {
  const bs = s === 0 ? 0 : v.lastIndexOf('\n', s - 1) + 1;
  const eEff = e > s && v[e - 1] === '\n' ? e - 1 : e;
  let be = v.indexOf('\n', eEff);
  if (be === -1) be = v.length;
  return { bs, be };
}

function commentSyntax() {
  if (lang === 'js' || lang === 'clike') return { a: '//', b: '' };
  if (lang === 'py' || lang === 'conf') return { a: '#', b: '' };
  if (lang === 'css') return { a: '/*', b: '*/' };
  if (lang === 'html' || lang === 'md') return { a: '<!--', b: '-->' };
  return null;
}

function toggleComment() {
  const syn = commentSyntax();
  if (!syn) {
    flash('No comment syntax for this file type');
    return;
  }
  const ta = els.ta;
  const v = ta.value;
  const s0 = ta.selectionStart;
  const e0 = ta.selectionEnd;
  const blk = lineBlock(v, s0, e0);
  const rows = v.slice(blk.bs, blk.be).split('\n');
  const used = rows.filter((r) => r.trim());
  if (!used.length) return;
  const isOff = (r) => {
    const t = r.trim();
    return t.indexOf(syn.a) === 0 && (!syn.b || t.slice(-syn.b.length) === syn.b);
  };
  let out;
  if (used.every(isOff)) {
    out = rows.map((r) => {
      if (!r.trim()) return r;
      const i = r.indexOf(syn.a);
      const head = r.slice(0, i);
      let tail = r.slice(i + syn.a.length);
      if (tail[0] === ' ') tail = tail.slice(1);
      if (syn.b) {
        const tr = tail.replace(/\s+$/, '');
        tail = (tr.slice(-syn.b.length) === syn.b ? tr.slice(0, -syn.b.length) : tr).replace(/\s$/, '');
      }
      return head + tail;
    });
  } else {
    let min = Infinity;
    for (const r of used) min = Math.min(min, /^[ \t]*/.exec(r)[0].length);
    out = rows.map((r) => {
      if (!r.trim()) return r;
      return r.slice(0, min) + syn.a + ' ' + r.slice(min) + (syn.b ? ' ' + syn.b : '');
    });
  }
  const text = out.join('\n');
  const delta = text.length - (blk.be - blk.bs);
  ta.setSelectionRange(blk.bs, blk.be);
  exec(text);
  if (s0 === e0) {
    const p = Math.max(blk.bs, s0 + delta);
    ta.setSelectionRange(p, p);
  } else {
    ta.setSelectionRange(blk.bs, blk.bs + text.length);
  }
  scheduleCursor();
}

function moveLines(dir) {
  const ta = els.ta;
  const v = ta.value;
  const s = ta.selectionStart;
  const e = ta.selectionEnd;
  const blk = lineBlock(v, s, e);
  const block = v.slice(blk.bs, blk.be);
  let from;
  let to;
  let text;
  let delta;
  if (dir > 0) {
    if (blk.be >= v.length) return;
    let ne = v.indexOf('\n', blk.be + 1);
    if (ne === -1) ne = v.length;
    const next = v.slice(blk.be + 1, ne);
    from = blk.bs;
    to = ne;
    text = next + '\n' + block;
    delta = next.length + 1;
  } else {
    if (blk.bs === 0) return;
    const ps = blk.bs - 1 === 0 ? 0 : v.lastIndexOf('\n', blk.bs - 2) + 1;
    const prev = v.slice(ps, blk.bs - 1);
    from = ps;
    to = blk.be;
    text = block + '\n' + prev;
    delta = -(prev.length + 1);
  }
  ta.setSelectionRange(from, to);
  exec(text);
  ta.setSelectionRange(s + delta, e + delta);
  scheduleCursor();
}

function dupLines(dir) {
  const ta = els.ta;
  const v = ta.value;
  const s = ta.selectionStart;
  const e = ta.selectionEnd;
  const blk = lineBlock(v, s, e);
  const block = v.slice(blk.bs, blk.be);
  if (dir > 0) {
    ta.setSelectionRange(blk.be, blk.be);
    exec('\n' + block);
    ta.setSelectionRange(s + block.length + 1, e + block.length + 1);
  } else {
    ta.setSelectionRange(blk.bs, blk.bs);
    exec(block + '\n');
    ta.setSelectionRange(s, e);
  }
  scheduleCursor();
}

function deleteLines() {
  const ta = els.ta;
  const v = ta.value;
  const blk = lineBlock(v, ta.selectionStart, ta.selectionEnd);
  let a = blk.bs;
  let b = blk.be;
  if (blk.be < v.length) b = blk.be + 1;
  else if (blk.bs > 0) a = blk.bs - 1;
  ta.focus();
  ta.setSelectionRange(a, b);
  document.execCommand('delete');
}

function indentExtra(before) {
  if (lang === 'md' || lang === 'plain') return '';
  if (lang === 'html') {
    return /<(?!\/|!|(?:br|hr|img|input|meta|link)\b)[A-Za-z][^<>]*(?<!\/)>\s*$/.test(before) ? '  ' : '';
  }
  const re = lang === 'py' ? /[{(\[:]\s*$/ : /[{(\[]\s*$/;
  return re.test(before) ? '  ' : '';
}

function insertLine(above) {
  const ta = els.ta;
  const v = ta.value;
  const blk = lineBlock(v, ta.selectionStart, ta.selectionStart);
  const row = v.slice(blk.bs, blk.be);
  const lead = /^[ \t]*/.exec(row)[0];
  if (above) {
    ta.setSelectionRange(blk.bs, blk.bs);
    exec(lead + '\n');
    const p = blk.bs + lead.length;
    ta.setSelectionRange(p, p);
  } else {
    ta.setSelectionRange(blk.be, blk.be);
    exec('\n' + lead + indentExtra(row));
  }
  scheduleCursor();
}

function editShortcut(e, mod, alt, key) {
  if (!mod && alt && e.shiftKey && key === 'f') {
    formatActive();
    return true;
  }
  if (mod && !alt && !e.shiftKey && (e.key === '/' || e.code === 'Slash')) {
    toggleComment();
    return true;
  }
  if (mod && !alt && e.shiftKey && key === 'k') {
    deleteLines();
    return true;
  }
  if (mod && !alt && key === 'enter') {
    insertLine(e.shiftKey);
    return true;
  }
  if (!mod && alt && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    const dir = e.key === 'ArrowDown' ? 1 : -1;
    if (e.shiftKey) dupLines(dir);
    else moveLines(dir);
    return true;
  }
  return false;
}

function smartEnter(e) {
  const ta = els.ta;
  const v = ta.value;
  const s = ta.selectionStart;
  const en = ta.selectionEnd;
  const ls = s === 0 ? 0 : v.lastIndexOf('\n', s - 1) + 1;
  const before = v.slice(ls, s);
  const lead = /^[ \t]*/.exec(before)[0];
  const prev = s > 0 ? v[s - 1] : '';
  const next = v[en] || '';
  e.preventDefault();
  const fixX = () => {
    const pos = ta.selectionStart;
    const lineStart = pos === 0 ? 0 : ta.value.lastIndexOf('\n', pos - 1) + 1;
    const x = (pos - lineStart) * charWidth() + 12;
    const w = ta.clientWidth || 800;
    if (x - ta.scrollLeft < 40) ta.scrollLeft = Math.max(0, x - 40);
    else if (x - ta.scrollLeft > w - 100) ta.scrollLeft = Math.max(0, x - Math.round(w * 0.5));
    syncTransform();
    schedule();
  };
  const pairBetween = s === en && !!prev && CLOSERS.indexOf(next) !== -1 && PAIRS[prev] === next && prev !== next;
  const tagBetween = lang === 'html' && s === en && prev === '>' && v.slice(s, s + 2) === '</';
  if (pairBetween || tagBetween) {
    exec('\n' + lead + '  \n' + lead);
    const pos = s + 1 + lead.length + 2;
    ta.setSelectionRange(pos, pos);
    fixX();
    requestAnimationFrame(fixX);
    scheduleCursor();
    return;
  }
  exec('\n' + lead + indentExtra(before));
  fixX();
  requestAnimationFrame(fixX);
}

function smartBackspace(e) {
  const ta = els.ta;
  const v = ta.value;
  const s = ta.selectionStart;
  if (s !== ta.selectionEnd || s === 0) return false;
  const prev = v[s - 1];
  const next = v[s];
  if (PAIRS[prev] && PAIRS[prev] === next) {
    e.preventDefault();
    ta.setSelectionRange(s - 1, s + 1);
    document.execCommand('delete');
    return true;
  }
  const ls = v.lastIndexOf('\n', s - 1) + 1;
  const before = v.slice(ls, s);
  if (before.length >= 2 && /^ +$/.test(before)) {
    const n = before.length % 2 === 0 ? 2 : 1;
    e.preventDefault();
    ta.setSelectionRange(s - n, s);
    document.execCommand('delete');
    return true;
  }
  return false;
}

function smartHome(e) {
  const ta = els.ta;
  const v = ta.value;
  const s = ta.selectionStart;
  if (s !== ta.selectionEnd) return;
  const ls = s === 0 ? 0 : v.lastIndexOf('\n', s - 1) + 1;
  let fe = v.indexOf('\n', ls);
  if (fe === -1) fe = v.length;
  const lead = /^[ \t]*/.exec(v.slice(ls, fe))[0].length;
  const first = ls + lead;
  if (s === first || lead === 0) return;
  e.preventDefault();
  ta.setSelectionRange(first, first);
  scheduleCursor();
}

function autoCloseOk(next) {
  return !next || /[\s)\]}>,;:.]/.test(next);
}

function typedChar(e) {
  const ch = e.key;
  if (ch.length !== 1 || lang === 'plain' || lang === 'md') return false;
  const ta = els.ta;
  const v = ta.value;
  const s = ta.selectionStart;
  const en = ta.selectionEnd;
  const sel = s !== en;
  const next = v[en] || '';
  const prev = s > 0 ? v[s - 1] : '';
  const isCloser = CLOSERS.indexOf(ch) !== -1;
  const isQuote = ch === '"' || ch === "'" || ch === '`';
  if ((isCloser || isQuote) && !sel && next === ch) {
    e.preventDefault();
    ta.setSelectionRange(s + 1, s + 1);
    scheduleCursor();
    return true;
  }
  if (isCloser) {
    if (sel) return false;
    const ls = s === 0 ? 0 : v.lastIndexOf('\n', s - 1) + 1;
    const before = v.slice(ls, s);
    if (before.length >= 2 && /^ +$/.test(before)) {
      e.preventDefault();
      ta.setSelectionRange(s - 2, s);
      exec(ch);
      return true;
    }
    return false;
  }
  const isOpen = ch === '(' || ch === '[' || ch === '{';
  if (!isOpen && !isQuote) return false;
  if (sel) {
    const inner = v.slice(s, en);
    e.preventDefault();
    exec(ch + inner + PAIRS[ch]);
    ta.setSelectionRange(s + 1, s + 1 + inner.length);
    scheduleCursor();
    return true;
  }
  if (isQuote) {
    let wordBefore = /[\w$]/.test(prev);
    if (wordBefore && lang === 'py' && /[rRbBfFuU]/.test(prev) && !/[\w$]/.test(v[s - 2] || '')) wordBefore = false;
    if (wordBefore || prev === ch) return false;
  }
  if (!autoCloseOk(next)) return false;
  e.preventDefault();
  exec(ch + PAIRS[ch]);
  ta.setSelectionRange(s + 1, s + 1);
  scheduleCursor();
  return true;
}
function onKeyDown(e) {
  if (e.isComposing) return;
  const gr = !!(e.getModifierState && e.getModifierState('AltGraph'));
  const alt = e.altKey && !gr;
  const mod = (e.ctrlKey || e.metaKey) && !gr;
  const key = e.key.toLowerCase();
  if (mod && !e.shiftKey && key === 's') {
    e.preventDefault();
    e.stopPropagation();
    save();
    return;
  }
  if (mod && !e.shiftKey && key === 'w') {
    e.preventDefault();
    e.stopPropagation();
    if (activePath) closeTab(activePath);
    return;
  }
  if (mod && !alt && key === 'z') {
    e.preventDefault();
    e.stopPropagation();
    histStep(e.shiftKey ? 1 : -1);
    return;
  }
  if (mod && !alt && !e.shiftKey && key === 'y') {
    e.preventDefault();
    e.stopPropagation();
    histStep(1);
    return;
  }
  if (e.key === 'Escape' && find.open) {
    e.preventDefault();
    e.stopPropagation();
    closeFind(false);
    return;
  }
  if (e.key === 'F3' && find.open) {
    e.preventDefault();
    e.stopPropagation();
    stepMatch(e.shiftKey ? -1 : 1);
    return;
  }
  if (!mod && !alt) e.stopPropagation();
  if (mod || alt) {
    if (editShortcut(e, mod, alt, key)) {
      e.preventDefault();
      e.stopPropagation();
    }
    return;
  }
  if (e.key === 'Tab') {
    e.preventDefault();
    indent(e.shiftKey);
    return;
  }
  if (e.key === 'Enter') {
    smartEnter(e);
    return;
  }
  if (e.key === 'Backspace') {
    smartBackspace(e);
    return;
  }
  if (e.key === 'Home' && !e.shiftKey) {
    smartHome(e);
    return;
  }
  if (e.key.length === 1) typedChar(e);
}

function onMainKeyDown(e) {
  const mod = e.ctrlKey || e.metaKey;
  if (!mod || e.altKey || e.shiftKey) return;
  const key = e.key.toLowerCase();
  if (key === 'f') {
    e.preventDefault();
    e.stopPropagation();
    openFind(false);
    return;
  }
  if (key === 'h') {
    e.preventDefault();
    e.stopPropagation();
    openFind(true);
    return;
  }
  if (key === 'w') {
    e.preventDefault();
    e.stopPropagation();
    if (activePath) closeTab(activePath);
  }
}

const CENTER_MIN_H = 120;
let centerRaf = 0;

function centerCaret() {
  applyScrollSpace();
}

function scheduleCenter() {
  if (centerRaf) return;
  centerRaf = requestAnimationFrame(() => {
    centerRaf = 0;
    centerCaret();
  });
}
const SPACE_LINES = 5;
let spaceRo = null;
let spaceKey = '';

function applyScrollSpace() {
  if (!els || !els.ta) return;
  const code = els.ta.parentElement;
  if (!code) return;
  ensureHs();
  if (typeof ResizeObserver === 'function' && !spaceRo) {
    spaceRo = new ResizeObserver(() => applyScrollSpace());
    spaceRo.observe(code);
  }
  const w = code.clientWidth;
  if (!w) return;
  const bottom = SPACE_LINES * LH + PAD;
  const key = String(bottom);
  if (key !== spaceKey) {
    spaceKey = key;
    els.ta.style.setProperty('padding-right', '12px', 'important');
    els.ta.style.setProperty('padding-bottom', bottom + 'px', 'important');
  }
  updateHs();
}
let hs = { el: null, inner: null, vx: 0, w: -1 };

function taMaxX() {
  return Math.max(0, els.ta.scrollWidth - els.ta.clientWidth);
}

function vMaxX() {
  const m = taMaxX();
  if (m <= 0) return 0;
  return m + Math.max(160, Math.round(els.ta.clientWidth * 0.45));
}

function curX() {
  const sl = els.ta.scrollLeft;
  const m = taMaxX();
  if (m <= 0) {
    hs.vx = 0;
    return 0;
  }
  if (Math.abs(sl - Math.min(hs.vx, m)) > 1) hs.vx = sl;
  return hs.vx;
}

function setVx(x) {
  const ta = els.ta;
  curX();
  const nx = Math.max(0, Math.min(vMaxX(), x));
  hs.vx = nx;
  const t = Math.min(nx, taMaxX());
  if (Math.abs(ta.scrollLeft - t) > 0.5) ta.scrollLeft = t;
  syncTransform();
  schedule();
  minimap.sync();
  scheduleSave();
}

function updateHs() {
  if (!hs.el) {
    ensureHs();
    if (!hs.el) return;
  }
  const ta = els.ta;
  const vmax = vMaxX();
  hs.el.hidden = vmax <= 0;
  if (vmax <= 0) return;
  hs.el.style.right = (ta.offsetWidth - ta.clientWidth) + 'px';
  const w = vmax + ta.clientWidth;
  if (hs.w !== w) {
    hs.w = w;
    hs.inner.style.width = w + 'px';
  }
  if (Math.abs(hs.el.scrollLeft - hs.vx) > 1) hs.el.scrollLeft = hs.vx;
}

function onHWheel(e) {
  if (e.ctrlKey) return;
  const horiz = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : (e.shiftKey ? e.deltaY : 0);
  if (!horiz) return;
  e.preventDefault();
  const d = e.deltaMode === 1 ? horiz * 20 : horiz;
  setVx(curX() + d);
}

function ensureHs() {
  if (hs.el || !els || !els.ta || !els.ta.parentElement) return;
  if (!document.getElementById('ideHsCss')) {
    const st = document.createElement('style');
    st.id = 'ideHsCss';
    st.textContent = '.ide-hs{position:absolute;left:0;bottom:0;z-index:4;height:14px;overflow-x:scroll;overflow-y:hidden;background:var(--bg-base)}.ide-hs-in{height:1px}.ide-ta::-webkit-scrollbar:horizontal{height:0;display:none}';
    document.head.appendChild(st);
  }
  const el = document.createElement('div');
  el.className = 'ide-hs';
  el.hidden = true;
  const inner = document.createElement('div');
  inner.className = 'ide-hs-in';
  el.appendChild(inner);
  els.ta.parentElement.appendChild(el);
  hs.el = el;
  hs.inner = inner;
  el.addEventListener('scroll', () => {
    if (Math.abs(el.scrollLeft - hs.vx) > 1) setVx(el.scrollLeft);
  });
  els.ta.addEventListener('wheel', onHWheel, { passive: false });
}

document.addEventListener('ide:tabs-rendered', () => applyScrollSpace());

function onInput() {
  histRecord();
  textChanged = true;
  schedule();
  scheduleCursor();
  scheduleCenter();
  lineMarks.touch();
}

function onScroll() {
  syncTransform();
  schedule();
  minimap.sync();
  scheduleSave();
}

function onTabClick(e) {
  const tabEl = e.target.closest('.ide-tab');
  if (!tabEl) return;
  const path = tabEl.dataset.path;
  if (e.target.closest('.ide-tab-x')) {
    closeTab(path);
    return;
  }
  activate(path);
}

function onTabAux(e) {
  if (e.button !== 1) return;
  const tabEl = e.target.closest('.ide-tab');
  if (!tabEl) return;
  e.preventDefault();
  closeTab(tabEl.dataset.path);
}

function onTabsWheel(e) {
  if (e.ctrlKey) return;
  const bar = els.tabs;
  if (bar.scrollWidth <= bar.clientWidth) return;
  const raw = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (!raw) return;
  e.preventDefault();
  bar.scrollLeft += e.deltaMode === 1 ? raw * 20 : raw;
}

export function getActivePath() {
  return activePath;
}
function problemsAsText() {
  const tab = activeTab();
  const file = tab ? relParts(tab.filePath || tab.path).join('/') : '';
  return diag.list.map((d) =>
    file + ':' + d.line + ':' + (d.col + 1) + ' ' + String(SEV_LABEL[d.sev]).toLowerCase() + ' ' + d.msg + (d.src ? ' (' + d.src + ')' : '')
  ).join('\n');
}

async function copyProblemsText() {
  if (!els) return;
  if (!diag.list.length) {
    flash('No problems to copy');
    return;
  }
  const text = problemsAsText();
  let ok = false;
  try {
    await navigator.clipboard.writeText(text);
    ok = true;
  } catch (_) {
    ok = false;
  }
  if (!ok) {
    const tmp = document.createElement('textarea');
    tmp.value = text;
    tmp.style.position = 'fixed';
    tmp.style.opacity = '0';
    document.body.appendChild(tmp);
    tmp.select();
    try {
      ok = document.execCommand('copy');
    } catch (_) {
      ok = false;
    }
    tmp.remove();
  }
  flash(ok ? 'Copied ' + diag.list.length + ' problem(s)' : 'Could not copy the problems', 2500);
}

const LINK_EXTS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json', '.vue', '.css', '.scss', '.py', '.php'];
const LINK_JS = /\.(js|jsx|mjs|cjs)$/i;
let linkCfg = new Map();

function linkSep(p) {
  return String(p).indexOf('\\') !== -1 ? '\\' : '/';
}

function linkDirOf(p) {
  const s = String(p);
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return i > 0 ? s.slice(0, i) : '';
}

function linkNameOf(p) {
  const s = String(p);
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
  return s.slice(i + 1);
}

function linkJoin(base, rel) {
  const sep = linkSep(base);
  const out = [];
  const parts = String(base).split(/[\\/]/).concat(String(rel).split(/[\\/]/));
  for (const p of parts) {
    if (p === '..') {
      if (out.length > 1) out.pop();
    } else if (p === '.' || (p === '' && out.length)) {
      continue;
    } else {
      out.push(p);
    }
  }
  return out.join(sep);
}

function linkStripJsonc(text) {
  let out = '';
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    const nx = text[i + 1];
    if (inStr) {
      out += c;
      if (c === '\\') {
        out += nx || '';
        i++;
      } else if (c === '"') {
        inStr = false;
      }
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
      continue;
    }
    if (c === '/' && nx === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    if (c === '/' && nx === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
      continue;
    }
    out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

async function linkReadConfig(dir) {
  if (linkCfg.has(dir)) return linkCfg.get(dir);
  let cfg = null;
  for (const name of ['tsconfig.json', 'jsconfig.json']) {
    let res = null;
    try {
      res = await window.electronAPI.readFile(linkJoin(dir, name));
    } catch (_) {
      res = null;
    }
    if (!res || !res.success || typeof res.content !== 'string') continue;
    try {
      const j = JSON.parse(linkStripJsonc(res.content));
      const co = (j && j.compilerOptions) || {};
      cfg = {
        baseUrl: typeof co.baseUrl === 'string' ? co.baseUrl : '',
        paths: co.paths && typeof co.paths === 'object' ? co.paths : {},
      };
      break;
    } catch (_) {
      continue;
    }
  }
  linkCfg.set(dir, cfg);
  return cfg;
}

async function linkAliasBases(fromDir, spec, root) {
  const out = [];
  const rootN = String(root || '').replace(/[\\/]+$/, '').toLowerCase();
  let dir = fromDir;
  for (let n = 0; n < 14 && dir; n++) {
    const cfg = await linkReadConfig(dir);
    if (cfg) {
      const base = linkJoin(dir, cfg.baseUrl || '.');
      for (const key of Object.keys(cfg.paths)) {
        const star = key.indexOf('*');
        let rest = null;
        if (star === -1) {
          if (spec === key) rest = '';
        } else {
          const pre = key.slice(0, star);
          const post = key.slice(star + 1);
          const okLen = spec.length >= pre.length + post.length;
          if (okLen && spec.indexOf(pre) === 0 && spec.slice(spec.length - post.length) === post) {
            rest = spec.slice(pre.length, spec.length - post.length);
          }
        }
        if (rest === null) continue;
        const targets = Array.isArray(cfg.paths[key]) ? cfg.paths[key] : [];
        for (const t of targets) out.push(linkJoin(base, String(t).replace('*', rest)));
      }
      if (cfg.baseUrl) out.push(linkJoin(base, spec));
    }
    if (/^[@~]\//.test(spec)) out.push(linkJoin(dir, 'src/' + spec.slice(2)));
    if (rootN && dir.replace(/[\\/]+$/, '').toLowerCase() === rootN) break;
    const up = linkDirOf(dir);
    if (!up || up === dir) break;
    dir = up;
  }
  return out;
}

async function linkListDir(dir, cache) {
  let ent = cache.get(dir);
  if (ent !== undefined) return ent;
  ent = null;
  try {
    const res = await window.ideAPI.readDir(dir);
    if (res && res.success) {
      ent = new Map((res.entries || []).map((x) => [String(x.name).toLowerCase(), x]));
    }
  } catch (_) {
    ent = null;
  }
  cache.set(dir, ent);
  return ent;
}

async function linkProbe(base, cache) {
  const tries = [base];
  for (const x of LINK_EXTS) tries.push(base + x);
  if (LINK_JS.test(base)) {
    const bare = base.replace(LINK_JS, '');
    for (const x of LINK_EXTS) tries.push(bare + x);
  }
  for (const t of tries) {
    const ent = await linkListDir(linkDirOf(t), cache);
    const hit = ent ? ent.get(linkNameOf(t).toLowerCase()) : null;
    if (hit && hit.type === 'file') return hit.path || t;
  }
  const parent = await linkListDir(linkDirOf(base), cache);
  const folder = parent ? parent.get(linkNameOf(base).toLowerCase()) : null;
  if (folder && folder.type === 'folder') {
    const inner = await linkListDir(folder.path || base, cache);
    if (inner) {
      for (const x of LINK_EXTS) {
        const h = inner.get('index' + x);
        if (h && h.type === 'file') return h.path || linkJoin(base, 'index' + x);
      }
    }
  }
  return null;
}

async function linkResolve(from, spec) {
  linkCfg = new Map();
  const cache = new Map();
  const fromDir = linkDirOf(from);
  const root = state.selectedRepoPath || '';
  let bases = [];
  if (spec.charAt(0) === '.') bases.push(linkJoin(fromDir, spec));
  else if (spec.charAt(0) === '/') bases.push(linkJoin(root || fromDir, spec));
  else bases = await linkAliasBases(fromDir, spec, root);
  for (const b of bases) {
    const hit = await linkProbe(b, cache);
    if (hit) return hit;
  }
  return null;
}

function linkSpecAt(text, col) {
  if (!text || !/\b(?:import|export|from|require)\b|@import|\burl\(|\b(?:src|href)\s*=/.test(text)) return null;
  const re = /(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const s = m.index;
    const en = s + m[0].length;
    if (col > s && col < en) {
      const spec = m[2];
      if (!spec || spec.indexOf('${') !== -1 || /\s/.test(spec) || /^(?:https?:|data:|mailto:|#)/.test(spec)) return null;
      return { spec, s: s + 1, e: en - 1 };
    }
  }
  return null;
}

function linkPoint(e) {
  const ta = els.ta;
  const r = ta.getBoundingClientRect();
  const px = e.clientX - r.left + curX() - 12;
  const py = e.clientY - r.top + ta.scrollTop - PAD;
  if (px < 0 || py < 0) return null;
  const line = Math.floor(py / LH);
  if (line >= lines.length) return null;
  return { line, col: Math.floor(px / charWidth()) };
}

async function linkJump(tab, spec) {
  flash('Looking for ' + spec + '...', 1500);
  let hit = null;
  try {
    hit = await linkResolve(tab.path, spec);
  } catch (_) {
    hit = null;
  }
  if (!hit) {
    flash('Cannot find a file for ' + spec, 3500);
    return;
  }
  openFile(hit);
}

function linkClick(e) {
  if (!els || e.target !== els.ta || e.button !== 0) return;
  if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
  const tab = activeTab();
  if (!isText(tab)) return;
  const pt = linkPoint(e);
  if (!pt) return;
  const hit = linkSpecAt(lines[pt.line], pt.col);
  if (!hit) return;
  e.preventDefault();
  e.stopPropagation();
  linkJump(tab, hit.spec);
}

function linkHover(e) {
  if (!els || e.target !== els.ta) return;
  let hot = false;
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
    const pt = linkPoint(e);
    hot = !!pt && !!linkSpecAt(lines[pt.line], pt.col);
  }
  const want = hot ? 'pointer' : '';
  if (els.ta.style.cursor !== want) els.ta.style.cursor = want;
}

function linkKeyUp(e) {
  if (!els) return;
  if ((e.key === 'Control' || e.key === 'Meta') && els.ta.style.cursor) els.ta.style.cursor = '';
}

document.addEventListener('click', linkClick, true);
document.addEventListener('mousemove', linkHover, true);
document.addEventListener('keyup', linkKeyUp, true);

export function mount(mainEl, handlers) {
  onChange = (handlers && handlers.onTabsChange) || null;
  mainEl.innerHTML = TEMPLATE;
  const crumbsEl = mainEl.querySelector('.ide-crumbs');
  crumbsEl.innerHTML = '<div class="ide-crumb-path"></div>' + RUNBAR_HTML +
    '<button class="ide-md-toggle" type="button" title="Preview Markdown" hidden>Preview</button>';
  els = {
    tabs: mainEl.querySelector('.ide-tabs'),
    crumbs: crumbsEl,
    crumbPath: crumbsEl.querySelector('.ide-crumb-path'),
    runbar: crumbsEl.querySelector('.ide-runbar'),
    dbgBtn: crumbsEl.querySelector('[data-rb="debug"]'),
    runBtn: crumbsEl.querySelector('[data-rb="run"]'),
    welcome: mainEl.querySelector('.ide-welcome'),
    home: mainEl.querySelector('.ide-welcome-home'),
    notice: mainEl.querySelector('.ide-notice'),
    dv: mainEl.querySelector('.ide-dv'),
    media: mainEl.querySelector('.ide-media'),
    editor: mainEl.querySelector('.ide-editor'),
    codewrap: mainEl.querySelector('.ide-codewrap'),
    minimap: mainEl.querySelector('.ide-minimap'),
    gutterInner: mainEl.querySelector('.ide-gutter-inner'),
    hlInner: mainEl.querySelector('.ide-hl-inner'),
    findInner: mainEl.querySelector('.ide-find-inner'),
    diagInner: mainEl.querySelector('.ide-diag-inner'),
    tip: mainEl.querySelector('.ide-diag-tip'),
    problems: mainEl.querySelector('.ide-problems'),
    pbList: mainEl.querySelector('.ide-pb-list'),
    pbTitle: mainEl.querySelector('.ide-pb-title'),
    stProb: mainEl.querySelector('.ide-st-problems'),
    find: mainEl.querySelector('.ide-find'),
    mdToggle: crumbsEl.querySelector('.ide-md-toggle'),
    mdPreview: mainEl.querySelector('.ide-md-preview'),
    findIn: mainEl.querySelector('.ide-find-in'),
    findCs: mainEl.querySelector('.ide-find-cs'),
    findCount: mainEl.querySelector('.ide-find-count'),
    findTog: mainEl.querySelector('.ide-find-tog'),
    repRow: mainEl.querySelector('.ide-find-rrow'),
    repIn: mainEl.querySelector('.ide-rep-in'),
    ta: mainEl.querySelector('.ide-ta'),
    msg: mainEl.querySelector('.ide-st-msg'),
    pos: mainEl.querySelector('.ide-st-pos'),
    eol: mainEl.querySelector('.ide-st-eol'),
    lang: mainEl.querySelector('.ide-st-lang'),
  };
  diffPane.mount(els.dv, { onOpenFile: (p) => openFile(p) });
  minimap.mount(els.minimap, els.ta);
  mediaViewer.mount(els.media, {
    onInfo: (text) => {
      const a = activeTab();
      if (a && a.media) els.pos.textContent = text || '';
    },
  });
  els.ta.addEventListener('input', onInput);
  els.ta.addEventListener('scroll', onScroll, { passive: true });
  els.ta.addEventListener('scroll', hideTip, { passive: true });
  els.ta.addEventListener('keydown', onKeyDown);
  els.ta.addEventListener('keydown', onDiagKey);
  els.ta.addEventListener('keyup', scheduleCursor);
  els.ta.addEventListener('mouseup', scheduleCursor);
  els.ta.addEventListener('mousemove', onTaMove);
  els.ta.addEventListener('mouseleave', hideTip);
  els.ta.addEventListener('focus', scheduleCursor);
  els.tabs.addEventListener('click', onTabClick);
  els.tabs.addEventListener('auxclick', onTabAux);
  els.tabs.addEventListener('wheel', onTabsWheel, { passive: false });
  els.findIn.addEventListener('input', () => runFind(true));
  els.findIn.addEventListener('keydown', onFindKey);
  els.repIn.addEventListener('keydown', onFindKey);
  els.find.addEventListener('click', onFindClick);
  els.mdToggle.addEventListener('click', () => {
    const tab = activeTab();
    if (tab && isMarkdown(tab)) setMarkdownPreview(!tab.markdownPreview);
  });
  els.runbar.addEventListener('click', onRunbarClick);
  els.stProb.addEventListener('click', () => setProblemsOpen(!problemsOpen));
  els.problems.addEventListener('click', onProblemsClick);
  mainEl.addEventListener('keydown', onMainKeyDown);
  window.addEventListener('beforeunload', persistNow);
  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => {
      rendered.to = -1;
      schedule();
    }).observe(els.codewrap);
  }
  ext.mount({
    onChange: () => {
      queueDiag(60);
      updateRunbar(activeTab());
    },
  });
  showTab(null);
}
function formatBuffer(tab) {
  if (!els || !isText(tab)) return false;
  const ta = els.ta;
  const text = ta.value;
  const out = fmt.formatText(text, tab.name);
  if (out === null || out === text) return false;
  const st = ta.scrollTop;
  const sl = ta.scrollLeft;
  const caret = ta.selectionStart;
  const before = text.slice(0, caret);
  const line = before.split('\n').length - 1;
  const col = caret - (before.lastIndexOf('\n') + 1);
  try { ta.setSelectionRange(0, text.length); } catch (_) {}
  exec(out);
  const starts = lineStartsOf(out);
  const ln = Math.min(line, starts.length - 1);
  const lineEnd = ln + 1 < starts.length ? starts[ln + 1] - 1 : out.length;
  const off = starts[ln] + Math.min(col, Math.max(0, lineEnd - starts[ln]));
  try { ta.setSelectionRange(off, off); } catch (_) {}
  ta.scrollTop = st;
  ta.scrollLeft = sl;
  scheduleCursor();
  return true;
}

function formatActive() {
  if (!els) return;
  const tab = activeTab();
  if (!isText(tab)) return;
  if (!ext.formatterOn()) {
    flash('Turn on the Prettier extension first (Extensions button)');
    return;
  }
  if (!fmt.canFormat(tab.name)) {
    flash('Prettier does not format this file type');
    return;
  }
  flash(formatBuffer(tab) ? 'Formatted ' + tab.name : 'Already formatted');
}

function formatOpenTabs() {
  if (!els) return;
  if (!ext.formatterOn()) {
    flash('Turn on the Prettier extension first (Extensions button)');
    return;
  }
  let n = 0;
  const act = activeTab();
  if (isText(act) && fmt.canFormat(act.name) && formatBuffer(act)) n++;
  for (const t of tabs) {
    if (t === act || !isText(t) || !fmt.canFormat(t.name)) continue;
    const out = fmt.formatText(t.content, t.name);
    if (out === null || out === t.content) continue;
    t.content = out;
    t.dirty = out !== t.saved;
    t.hist = null;
    n++;
  }
  renderTabs();
  notify();
  flash(n ? 'Formatted ' + n + ' file(s). Press Ctrl+S to save.' : 'All open files are already formatted');
}

document.addEventListener('ide:format-document', () => {
  formatActive();
});
document.addEventListener('ide:format-open', () => {
  formatOpenTabs();
});
document.addEventListener('ide:open-at', (e) => {
  const d = e && e.detail;
  if (!d || !d.path) return;
  openAt(d.path, d.line, d.col, d.len);
});
function retargetTabs(from, to) {
  if (!els || !from || !to) return;
  const nf = String(from).replace(/\\/g, '/');
  const nfl = nf.toLowerCase();
  const toSep = String(to).indexOf('\\') !== -1 ? '\\' : '/';
  let changed = false;
  for (const t of tabs) {
    if (t.kind) continue;
    const np = t.path.replace(/\\/g, '/');
    const npl = np.toLowerCase();
    let tail = null;
    if (npl === nfl) tail = '';
    else if (npl.indexOf(nfl + '/') === 0) tail = np.slice(nf.length);
    if (tail === null) continue;
    const wasActive = t.path === activePath;
    t.path = to + (toSep === '\\' ? tail.replace(/\//g, '\\') : tail);
    t.key = pathKey(t.path);
    t.name = t.path.split(/[\\/]/).pop();
    if (wasActive) activePath = t.path;
    changed = true;
  }
  if (!changed) return;
  renderTabs();
  renderCrumbs(activeTab());
  notify();
}

document.addEventListener('ide:path-moved', (e) => {
  const d = e && e.detail;
  if (d) retargetTabs(d.from, d.to);
});
let autoSaving = false;

async function autoSaveDirty() {
  if (!els || autoSaving) return;
  saveViewState();
  const list = tabs.filter((t) => isText(t) && t.dirty);
  if (!list.length) return;
  autoSaving = true;
  let n = 0;
  try {
    for (const tab of list) {
      const text = tab.content;
      const before = tab.saved;
      const out = tab.eol === '\r\n' ? text.replace(/\n/g, '\r\n') : text;
      let res = null;
      try {
        res = await window.electronAPI.writeFile(tab.path, out);
      } catch (_) {
        res = null;
      }
      if (!res || !res.success) continue;
      if (before !== text) {
        document.dispatchEvent(new CustomEvent('ide:history-add', {
          detail: { type: 'edit', path: tab.path, before, after: text, eol: tab.eol },
        }));
      }
      tab.saved = text;
      tab.dirty = tab.content !== text;
      if (tab.path === activePath) {
        textChanged = true;
        schedule();
      }
      n++;
    }
  } finally {
    autoSaving = false;
  }
  if (n) {
    renderTabs();
    notify();
    persistNow();
    flash('Auto-saved ' + n + ' file' + (n === 1 ? '' : 's'), 2500);
  }
}

window.addEventListener('blur', () => {
  autoSaveDirty();
});
window.addEventListener('pagehide', () => {
  autoSaveDirty();
});
window.addEventListener('beforeunload', () => {
  autoSaveDirty();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) autoSaveDirty();
});
document.addEventListener('ide:theme-changed', () => {
  if (!els) return;
  charW = 0;
  invalidate();
  minimap.setContent(lines, lang, true);
});
