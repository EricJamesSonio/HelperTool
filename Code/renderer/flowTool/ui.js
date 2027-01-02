import { state as appState } from '../app_manager/appState.js';
import { handleReply, getSession, resetSession } from '../researcher/assist/orchestrator.js';
import { detectReply, PROTOCOL_PROMPT, PROTOCOL_TITLE } from '../researcher/assist/protocol.mjs';
import { processText } from './processor.mjs';
import { parseContentBlocks } from '../globalSeeder/parser.js';
import { state, POLL_MS, loadAuto, saveAuto } from './state.js';
import { guardAsync, GUARDS } from '../shared/guards.js';
import {
  buildReview,
  loadDiff,
  chooseCandidate,
  applyReview,
  summarize,
  entryKind,
  isActive,
  collapseDiff,
} from './review.js';
import { isMulti, candidateLabel, currentCandidate } from './review.js';
import { createCodeViewer } from '../shared/codeViewer.js';
import { splitDeleteBlocks } from './deleteBlocks.js';
import { buildDeleteEntries } from './deleteReview.js';
import { confirmDialog } from '../utils/confirmDialog.js';


let viewer = null;


let lastReply = '';
const BADGE_TEXT = {
  idle: 'Idle',
  working: 'Working...',
  ready: 'Ready',
  warning: 'Needs attention',
  error: 'Problem',
  review: 'Human review',
  done: 'Done',
  unknown: 'No marker',
};
const STEP_ICON = { pending: '-', active: '', done: '+', warn: '!', error: 'x' };
const KIND_LABEL = {
  new: 'new',
  overwrite: 'overwrite',
  patch: 'patch',
  delete: 'delete',
  missing: 'not found',
  invalid: 'invalid',
  applied: 'applied',
  problem: 'failed',
  multi: 'several targets',
};

let els = null;

function api() {
  const fs = window.electronAPI.fileSeeder;
  return {
    parse: parseContentBlocks,
    previewContent: (b, e) => fs.previewContent(b, e),
    previewDelete: (b, r) => fs.flowPreviewDelete(b, r),
    getPatchedPreview: (b, r, e) => fs.getPatchedPreview(b, r, e),
    seedContent: (b, p) => fs.seedContent(b, p),
    applyContent: async (b, p, m) => {
      const doomed = p.filter((x) => x.mode === 'delete');
      if (doomed.length) {
        const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        const entries = (state.review && state.review.entries) || [];
        const list = doomed.map((x) => {
          const hit = entries.find((e) => e.mode === 'delete' && e.resolved === x.resolved);
          return esc(x.resolved) + (hit && !hit.restorable ? ' (cannot be reverted)' : '');
        }).join('<br>');
        const ok = await confirmDialog('Delete <strong>' + doomed.length + '</strong> file(s)?<br><br>' + list);
        if (!ok) return { error: 'Apply cancelled. Nothing was changed.' };
      }
      return fs.flowApply(b, p, m);
    },
  };
}

async function readClip() {
  try {
    let res = await window.electronAPI.researcher.readClipboard();
    if (res && typeof res.then === 'function') res = await res;
    let text = res && res.text;
    if (text && typeof text.then === 'function') text = await text;
    return typeof text === 'string' ? text : '';
  } catch (_) {
    return '';
  }
}

async function writeClip(text) {
  try {
    const res = await window.electronAPI.researcher.writeClipboard(text);
    return !!(res && res.success);
  } catch (_) {
    return false;
  }
}

function show(el, visible) {
  if (el) el.classList.toggle('ft-hidden', !visible);
}

function setBadge(key) {
  const k = BADGE_TEXT[key] ? key : 'idle';
  els.badge.dataset.state = k;
  els.badge.textContent = BADGE_TEXT[k];
}

function updateRound() {
  const s = getSession();
  els.round.textContent = 'Round ' + s.round + ' | ' + s.sentCount + ' file(s) sent';
}

function setBusy(busy) {
  state.busy = busy;
  els.processBtn.disabled = busy;
  show(els.cancelBtn, busy);
  if (busy && els.right) els.right.dataset.mode = 'review';
}

function makeEl(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}

function renderSteps(steps) {
  els.steps.textContent = '';
  for (const st of steps) {
    const row = makeEl('div', 'ft-step');
    row.dataset.state = st.state;
    row.appendChild(makeEl('span', 'ft-step-icon', STEP_ICON[st.state] || ''));
    row.appendChild(makeEl('span', 'ft-step-label', st.label));
    if (st.detail) row.appendChild(makeEl('span', 'ft-step-detail', st.detail));
    els.steps.appendChild(row);
  }
  show(els.steps, steps.length > 0);
}

function addLine(tone, text) {
  const row = makeEl('div', 'ft-line', text);
  row.dataset.tone = tone;
  els.lines.appendChild(row);
}

function renderResult(result) {
  els.resultTitle.textContent = result.title || '';
  els.lines.textContent = '';
  for (const line of result.lines || []) addLine(line.tone || 'info', line.text);
  show(els.result, true);
}

let replyText = '';

function showReply(text, label) {
  replyText = text;
  els.replyTitle.textContent = label ? 'Reply for Claude - ' + label : 'Reply for Claude';
  els.replyText.textContent = text;
  els.replyMeta.textContent = text.length + ' chars';
  const withReview = !!state.review;
  els.right.dataset.reply = withReview ? 'compact' : 'full';
  els.reply.dataset.open = String(!withReview);
  els.replyToggle.textContent = 'Show';
  show(els.replyToggle, withReview);
  show(els.reply, true);
}

function hideReply() {
  replyText = '';
  els.replyText.textContent = '';
  els.right.dataset.reply = 'none';
  show(els.reply, false);
}
function setBanner(tone, text) {
  els.banner.dataset.tone = tone;
  els.banner.textContent = text;
  show(els.banner, !!text);
}

function clearReview() {
  disposeViewer();
  state.review = null;
  state.selected = -1;
  els.reviewBody.dataset.empty = 'true';
  els.chips.textContent = '';
  els.files.textContent = '';
  els.detail.textContent = '';
  setBanner('info', '');
  els.applyBtn.disabled = true;
  hideReply();
  const empty = makeEl('div', 'ft-empty', 'Nothing to review yet. Copy Claude\'s reply and press Process clipboard. File contents and the dry run result appear here.');
  els.detail.appendChild(empty);
}

function renderChips() {
  els.chips.textContent = '';
  if (!state.review) return;
  const c = summarize(state.review);
  const order = ['new', 'overwrite', 'patch', 'delete', 'problem', 'invalid', 'applied', 'skip', 'multi'];
  for (const k of order) {
    if (!c[k]) continue;
    const chip = makeEl('span', 'ft-chip', c[k] + ' ' + (KIND_LABEL[k] || k));
    chip.dataset.kind = k === 'delete' ? 'problem' : k;
    els.chips.appendChild(chip);
  }
}

function refreshApply() {
  const r = state.review;
  const n = r ? r.entries.filter(isActive).length : 0;
  els.applyBtn.disabled = n === 0 || state.busy;
  els.applyBtn.textContent = n ? 'Apply selected (' + n + ')' : 'Apply selected';
}

function renderFiles() {
  els.files.textContent = '';
  const r = state.review;
  if (!r) return;
  r.entries.forEach((e, i) => {
    const row = makeEl('div', 'ft-file');
    row.dataset.selected = String(i === state.selected);
    row.dataset.skipped = String(!isActive(e) && !e.applied);
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = isActive(e) || e.applied;
    box.disabled = e.applied || !!e.blocked;
    box.title = e.invalid ? 'Invalid syntax. It is selected anyway; untick to skip it.' : 'Include in Apply';
    box.addEventListener('click', (ev) => ev.stopPropagation());
    box.addEventListener('change', () => {
      e.skipped = !box.checked;
      if (e.invalid) e.allowInvalid = box.checked;
      renderFiles();
      renderChips();
      refreshApply();
    });
    const main = makeEl('div', 'ft-file-main');
    main.appendChild(makeEl('div', 'ft-file-name', e.resolved));
    let sub = e.resolved !== e.relPath ? 'from ' + e.relPath : e.mode !== 'full' ? 'mode: ' + e.mode : '';
    if (isMulti(e)) sub = (sub ? sub + ' | ' : '') + e.candidates.length + ' possible targets';
    if (e.failReason && !e.applied) {
      sub = 'FAILED: ' + e.failReason;
      main.title = e.failReason;
    }
    if (sub) {
      const subEl = makeEl('div', 'ft-file-sub', sub);
      if (e.failReason && !e.applied) subEl.style.color = '#f87171';
      main.appendChild(subEl);
    }
    const kind = entryKind(e);
    const chip = makeEl('span', 'ft-chip', KIND_LABEL[kind] || kind);
    chip.dataset.kind = kind === 'delete' || kind === 'missing' ? 'problem' : kind;
    row.appendChild(box);
    row.appendChild(main);
    row.appendChild(chip);
    row.addEventListener('click', () => selectEntry(i));
    els.files.appendChild(row);
  });
}

function addNote(wrap, tone, text) {
  const n = makeEl('div', 'ft-note', text);
  n.dataset.tone = tone;
  wrap.appendChild(n);
}

function disposeViewer() {
  if (viewer) {
    viewer.destroy();
    viewer = null;
  }
}

function renderDetail() {
  disposeViewer();
  els.detail.textContent = '';
  const r = state.review;
  const e = r && r.entries[state.selected];
  if (!e) {
    els.detail.appendChild(makeEl('div', 'ft-empty', 'Select a file on the left to see what will change.'));
    return;
  }
  const head = makeEl('div', 'ft-detail-head');
  head.appendChild(makeEl('div', 'ft-detail-path', e.resolved));
  const kind = entryKind(e);
  const chip = makeEl('span', 'ft-chip', KIND_LABEL[kind] || kind);
  chip.dataset.kind = kind === 'delete' || kind === 'missing' ? 'problem' : kind;
  head.appendChild(chip);
  if (e.stats) head.appendChild(makeEl('span', 'ft-note', '+' + e.stats.add + ' / -' + e.stats.del));
  els.detail.appendChild(head);

  if (isMulti(e)) {
    els.detail.appendChild(makeEl('div', 'ft-note', e.candidates.length + ' possible targets. The seeder picked one; change it here if needed.'));
    const sel = document.createElement('select');
    sel.className = 'ft-select';
    const cur = currentCandidate(e);
    if (cur === null) {
      const o0 = makeEl('option', '', e.resolved + ' (current)');
      o0.value = '__current__';
      o0.selected = true;
      sel.appendChild(o0);
    }
    for (const c of e.candidates) {
      const o = makeEl('option', '', candidateLabel(e, c));
      o.value = c;
      if (c === cur) o.selected = true;
      sel.appendChild(o);
    }
    sel.addEventListener('change', () => {
      if (sel.value === '__current__') return;
      chooseCandidate(r, state.selected, sel.value);
      renderAll();
    });
    els.detail.appendChild(sel);
  }

  const notes = makeEl('div', 'ft-notes');
  if (e.failReason && !e.applied) addNote(notes, 'error', 'Apply failed: ' + e.failReason);
  if (e.applyNote) addNote(notes, 'warn', e.applyNote);
  if (e.invalid) addNote(notes, 'error', 'Syntax problem detected. This file is still selected for Apply; untick it to skip.');
  if (e.syntaxError) addNote(notes, 'error', 'Syntax: ' + e.syntaxError);
  if (e.warning) addNote(notes, 'warn', e.warning);
  if (e.parseWarning) addNote(notes, 'warn', e.parseWarning);
  for (const rep of e.repairs || []) addNote(notes, 'info', 'Repaired: ' + (typeof rep === 'string' ? rep : JSON.stringify(rep)));
  if (e.diffError) addNote(notes, 'error', 'Preview: ' + e.diffError);
  if (e.result) addNote(notes, 'ok', e.result);
  if (notes.childNodes.length) els.detail.appendChild(notes);

  const tabs = makeEl('div', 'ft-tabs');
  for (const [id, label] of [['diff', 'Changes'], ['full', 'Full file']]) {
    const b = makeEl('button', 'ft-btn ft-tab', label);
    b.dataset.active = String(state.view === id);
    b.addEventListener('click', () => {
      state.view = id;
      renderDetail();
    });
    tabs.appendChild(b);
  }
  els.detail.appendChild(tabs);

  if (!e.diff) {
    els.detail.appendChild(makeEl('div', 'ft-note', 'Loading preview...'));
    return;
  }

  const host = makeEl('div', 'cv-boxed');
  els.detail.appendChild(host);
  viewer = createCodeViewer(host);
  const removing = e.mode === 'delete';
  if (state.view === 'full') {
    const full = removing ? e.original : e.final;
    viewer.showCode(full == null ? e.content : full, { name: e.resolved });
  } else {
    const empty = removing ? 'No text preview for this delete.' : 'No changes. The file already matches.';
    viewer.showDiff(collapseDiff(e.diff), { name: e.resolved, empty });
  }
}

async function selectEntry(i) {
  state.selected = i;
  renderFiles();
  renderDetail();
  const r = state.review;
  if (!r || !r.entries[i] || r.entries[i].diff) return;
  const token = r;
  await loadDiff(r, i, api());
  if (state.review !== token || state.selected !== i) return;
  renderFiles();
  renderDetail();
}

function renderAll() {
  els.reviewBody.dataset.empty = state.review ? 'false' : 'true';
  renderChips();
  renderFiles();
  renderDetail();
  refreshApply();
  if (state.review && state.selected >= 0) {
    const e = state.review.entries[state.selected];
    if (e && !e.diff) selectEntry(state.selected);
  }
}

async function openReview(seederText, deletes = []) {
  clearReview();
  const split = splitDeleteBlocks(seederText || '');
  const paths = Array.from(new Set(deletes.concat(split.deletes)));
  if (!seederText && !paths.length) return;
  const base = appState.selectedRepoPath;
  if (!base) {
    setBanner('error', 'No repository selected.');
    return;
  }
  setBanner('info', 'Running the dry run...');
  let review = { basePath: base, entries: [], error: '' };
  try {
    if (split.hasBlocks || !paths.length) review = await buildReview(base, split.rest, api());
    if (!review.error && paths.length) {
      const removals = await buildDeleteEntries(base, paths, api().previewDelete);
      review.entries = review.entries.concat(removals);
    }
  } catch (err) {
    setBanner('error', 'Dry run failed: ' + ((err && err.message) || err));
    return;
  }
  if (review.error) {
    setBanner('error', review.error);
    return;
  }
  setBanner('info', '');
  state.review = review;
  state.view = 'diff';
  const first = review.entries.findIndex((e) => !e.skipped);
  state.selected = first >= 0 ? first : 0;
  renderAll();
}

function describeApply(res) {
  const failed = res.failed || [];
  const ok = res.count - failed.length;
  const lines = [];
  lines.push({
    tone: failed.length ? 'warn' : 'ok',
    text: 'Applied ' + ok + ' of ' + res.count + ' file(s): ' + res.created.length + ' created, ' + res.overwritten.length + ' overwritten, ' + res.patched.length + ' patched, ' + res.deleted.length + ' deleted.',
  });
  for (const f of failed) {
    lines.push({ tone: 'error', text: 'FAILED ' + f.path + ' - ' + f.reason });
  }
  for (const n of res.notices || []) {
    lines.push({ tone: 'info', text: 'Note ' + (n.path || '') + ' - ' + (n.notice || '') });
  }
  const blocked = failed.filter((f) => /is a file, not a folder|folder with that name|ENOTDIR|EEXIST/.test(f.reason));
  if (blocked.length) {
    lines.push({
      tone: 'warn',
      text: 'Fix: a file is in the way of a folder (or the reverse). Delete the blocking file named above, then press Apply selected again. Failed files stay selected.',
    });
  } else if (failed.length) {
    lines.push({ tone: 'warn', text: 'Failed files stay selected. Fix the cause, or untick them, then press Apply selected again.' });
  }
  return lines;
}

const applySelected = guardAsync(async function applySelected() {
  const r = state.review;
  if (!r || state.busy) return;
  els.applyBtn.disabled = true;
  setBanner('info', 'Applying...');
  let res;
  try {
    res = await applyReview(r, api());
  } catch (err) {
    res = { error: (err && err.message) || String(err) };
  }
  if (res.error) {
    setBanner('error', res.error);
    renderResult({ title: 'Apply failed', lines: [{ tone: 'error', text: res.error }] });
    refreshApply();
    return;
  }
  const bad = res.failed.length;
  const ok = res.count - bad;
  setBanner(
    bad ? 'error' : 'ok',
    'Applied ' + ok + ' file(s)' + (bad ? ', ' + bad + ' failed. Reasons are in the log on the left and on each file.' : '.')
  );
  renderResult({ title: bad ? 'Apply finished with ' + bad + ' failure(s)' : 'Apply finished', lines: describeApply(res) });
  setBadge(bad ? 'warning' : 'done');
  if (bad) {
    console.warn('[FlowTool] seed errors:', res.errors);
    const firstBad = r.entries.findIndex((e) => e.failed && !e.applied);
    if (firstBad >= 0) state.selected = firstBad;
  }
  const refresh = document.getElementById('refreshBtn');
  if (refresh) refresh.click();
  renderAll();
}, { key: 'ft:apply', minGapMs: GUARDS.APPLY_GAP_MS });

async function run(text) {
  if (state.busy) return;
  const runId = ++state.runId;
  setBusy(true);
  setBadge('working');
  show(els.result, false);
  clearReview();
  renderSteps([]);
  let result;
  let deletes = [];
  let rejected = [];
  try {
    const split = splitDeleteBlocks(text);
    const processed = processText(appState.selectedRepoPath || '', split.rest);
    if (processed.kind === 'file_changes') {
      deletes = split.deletes;
      rejected = split.rejected;
    }
    if ((deletes.length || rejected.length) && !split.hasBlocks) {
      result = {
        status: deletes.length ? 'ready' : 'warning',
        title: deletes.length ? 'Delete request' : 'Delete blocks rejected',
        lines: deletes.map((p) => ({ tone: 'warn', text: 'Delete requested: ' + p })),
        replyText: '',
      };
    } else {
      result = await handleReply(split.rest, {
        parsed: processed.parsed,
        onStep: (steps) => {
          if (runId === state.runId) renderSteps(steps);
        },
        isCancelled: () => runId !== state.runId,
      });
    }
  } catch (err) {
    result = {
      status: 'error',
      title: 'Helper failed',
      lines: [{ tone: 'error', text: (err && err.message) || String(err) }],
      replyText: '',
    };
  }
  if (runId !== state.runId) return;
  setBusy(false);
  if (result.status === 'cancelled') {
    setBadge('idle');
    show(els.steps, false);
    updateRound();
    return;
  }
  setBadge(result.status);
  renderResult(result);
  for (const p of rejected) addLine('error', 'Ignored delete block with content: ' + p);
  updateRound();
  if (result.seederText || deletes.length) await openReview(result.seederText, deletes);
  if (runId !== state.runId) return;
  if (result.replyText) {
    showReply(result.replyText, result.title);
    const copied = await writeClip(result.replyText);
    state.lastSeen = result.replyText;
    lastReply = result.replyText;
    addLine(
      copied ? 'ok' : 'warn',
      copied
        ? 'Reply copied (' + result.replyText.length + ' chars) and shown on the right. Paste it into Claude.'
        : 'Could not copy automatically. Use Copy reply on the right.'
    );
  }
}

const processClipboard = guardAsync(async function processClipboard() {
  let text = await readClip();
  state.lastSeen = text;
  if (!detectReply(text) && detectReply(els.box.value)) text = els.box.value;
  if (lastReply && text === lastReply) {
    setBadge('idle');
    renderResult({
      title: 'Already processed',
      lines: [
        { tone: 'info', text: 'The clipboard holds the reply for Claude that this tool already copied.' },
        { tone: 'info', text: 'Paste it into Claude, then copy Claude\'s next answer. With Auto on, it is processed as soon as you copy it.' },
      ],
    });
    return;
  }
  if (text.trim() === '[object Promise]') {
    setBadge('idle');
    renderResult({
      title: 'Clipboard holds "[object Promise]"',
      lines: [{ tone: 'warn', text: 'Something copied a Promise instead of text. Copy Claude\'s reply again.' }],
    });
    return;
  }
  if (!text.trim()) {
    setBadge('idle');
    renderResult({ title: 'Clipboard is empty', lines: [{ tone: 'info', text: 'Copy Claude\'s reply first.' }] });
    return;
  }
  run(text);
}, { key: 'ft:process', minGapMs: GUARDS.PROCESS_GAP_MS });

async function tick() {
  if (state.ticking || !state.auto || state.busy || !isOpen()) return;
  state.ticking = true;
  try {
    const text = await readClip();
    if (!text || text === state.lastSeen) return;
    state.lastSeen = text;
    if (!detectReply(text)) return;
    run(text);
  } finally {
    state.ticking = false;
  }
}

function cancel() {
  state.runId += 1;
  setBusy(false);
  setBadge('idle');
  show(els.steps, false);
  renderResult({ title: 'Cancelled', lines: [] });
}

function newTicket() {
  state.runId += 1;
  setBusy(false);
  resetSession();
  els.box.value = '';
  show(els.steps, false);
  show(els.result, false);
  clearReview();
  setBadge('idle');
  updateRound();
}

function insertProtocol() {
  if (els.box.value.includes(PROTOCOL_TITLE)) return;
  const current = els.box.value.replace(/\s+$/, '');
  els.box.value = (current ? current + '\n\n' : '') + PROTOCOL_PROMPT;
  els.box.scrollTop = els.box.scrollHeight;
}

export function isOpen() {
  const p = document.getElementById('ftPanel');
  return !!(p && p.classList.contains('open'));
}

export function startPolling() {
  stopPolling();
  state.timer = null;
  const schedule = () => {
    state.timer = setTimeout(async () => {
      if (!isOpen()) { stopPolling(); return; }
      try { await tick(); } catch (_) {}
      if (isOpen()) schedule();
    }, POLL_MS);
  };
  schedule();
}

export function stopPolling() {
  if (state.timer) { clearTimeout(state.timer); clearInterval(state.timer); }
  state.timer = null;
}

export async function seedLastSeen() {
  state.lastSeen = await readClip();
}

export function wire(root, onClose) {
  els = {
    badge: root.querySelector('#ftBadge'),
    round: root.querySelector('#ftRound'),
    auto: root.querySelector('#ftAuto'),
    box: root.querySelector('#ftBox'),
    processBtn: root.querySelector('#ftProcessBtn'),
    cancelBtn: root.querySelector('#ftCancelBtn'),
    steps: root.querySelector('#ftSteps'),
    result: root.querySelector('#ftResult'),
    resultTitle: root.querySelector('#ftResultTitle'),
    lines: root.querySelector('#ftLines'),
    chips: root.querySelector('#ftChips'),
    banner: root.querySelector('#ftBanner'),
    files: root.querySelector('#ftFiles'),
    detail: root.querySelector('#ftDetail'),
    reviewBody: root.querySelector('#ftReviewBody'),
    applyBtn: root.querySelector('#ftApplyBtn'),
    right: root.querySelector('#ftRight'),
    reply: root.querySelector('#ftReply'),
    replyTitle: root.querySelector('#ftReplyTitle'),
    replyMeta: root.querySelector('#ftReplyMeta'),
    replyText: root.querySelector('#ftReplyText'),
    replyToggle: root.querySelector('#ftReplyToggle'),
    replyCopy: root.querySelector('#ftReplyCopy'),
  };
  state.auto = loadAuto();
  els.auto.checked = state.auto;
  els.auto.addEventListener('change', () => {
    state.auto = els.auto.checked;
    saveAuto(state.auto);
    if (state.auto) seedLastSeen();
  });
  els.processBtn.addEventListener('click', processClipboard);
  els.cancelBtn.addEventListener('click', cancel);
  root.querySelector('#ftCloseBtn').addEventListener('click', onClose);
  root.querySelector('#ftProtocolBtn').addEventListener('click', insertProtocol);
  root.querySelector('#ftNewBtn').addEventListener('click', newTicket);
  root.querySelector('#ftClearBtn').addEventListener('click', () => {
    els.box.value = '';
  });
  root.querySelector('#ftCopyBtn').addEventListener('click', async () => {
    const ok = await writeClip(els.box.value);
    addLine(ok ? 'ok' : 'warn', ok ? 'Box copied.' : 'Could not copy.');
    show(els.result, true);
  });
  els.replyCopy.addEventListener('click', async () => {
    if (!replyText) return;
    const ok = await writeClip(replyText);
    els.replyCopy.textContent = ok ? 'Copied' : 'Copy failed';
    setTimeout(() => {
      els.replyCopy.textContent = 'Copy reply';
    }, 1200);
  });
  els.replyToggle.addEventListener('click', () => {
    const open = els.reply.dataset.open === 'true';
    els.reply.dataset.open = String(!open);
    els.replyToggle.textContent = open ? 'Show' : 'Hide';
  });
  root.querySelector('#ftSelAllBtn').addEventListener('click', () => setAll(true));
  root.querySelector('#ftSelNoneBtn').addEventListener('click', () => setAll(false));
  els.applyBtn.addEventListener('click', applySelected);
  root.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      onClose();
    }
  });
  clearReview();
  setBadge('idle');
  updateRound();
}

function setAll(on) {
  const r = state.review;
  if (!r) return;
  for (const e of r.entries) {
    if (e.applied) continue;
    e.skipped = !on;
    if (e.invalid) e.allowInvalid = on;
  }
  renderFiles();
  renderChips();
  refreshApply();
}

export function refreshHeader() {
  if (els) updateRound();
}