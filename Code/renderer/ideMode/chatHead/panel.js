import { listFunctions, saveFunction, removeFunction, newId, parseFolders } from './store.js';
import { checkFunctions, resetAvailability } from './availability.js';
import { createBot, botColor, botMood } from '../../automationTool/pixelBot.js';
import { computeSteps, stateLabel, categoryOf, timeAgo } from '../../automationTool/flow.js';
import { state as appState } from '../../app_manager/appState.js';
import { state as wsState, loadAll, flushSave } from '../../workspace/workspaceStore.js';
import {
  BOARD_STATUSES,
  BOARD_LABELS,
  BOARD_COLORS,
  getBoardProjects,
  setProjectBoardStatus,
} from '../../workspace/projectManager.js';

const RUN_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><path d="M4 2.5v11l9-5.5z"/></svg>';
const AUTO_POLL_MS = 2500;

const BUILTIN_FN = {
  id: 'builtin-get-codebase',
  name: 'get codebase (active repo)',
  type: 'structure',
  folders: [],
  files: true,
};

const BOARD_MOOD = {
  focus: 'active',
  next: 'idle',
  backlog: 'idle',
  hold: 'waiting',
  done: 'done',
};

const AUTO_FILTERS = [
  { key: 'active', label: 'Running', color: '#3b82f6' },
  { key: 'review', label: 'Needs review', color: '#f59e0b' },
  { key: 'failed', label: 'Failed', color: '#ef4444' },
  { key: 'all', label: 'All', color: '#8b949e' },
];

const AUTO_CATEGORY_COLORS = {
  active: '#3b82f6',
  review: '#f59e0b',
  failed: '#ef4444',
  done: '#22c55e',
};

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function currentRepo() {
  return appState.selectedRepoPath || '';
}

function repoName(repo) {
  return String(repo || '').split(/[\\/]/).filter(Boolean).pop() || '';
}

function availSig(fns) {
  return currentRepo() + '#' + fns.map((f) => f.id + ':' + (f.folders || []).join('|')).join(';');
}

export function createPanel(opts) {
  const el = document.createElement('div');
  el.id = 'ideHdPanel';
  el.className = 'ide-hd-panel ide-root';
  el.hidden = true;
  let editing = null;
  let busyId = '';
  let msg = '';
  let msgWarn = false;
  let tab = 'functions';
  let boardStatus = 'focus';
  let boardToken = 0;
  let autoFilter = 'active';
  let autoTickets = [];
  let autoToken = 0;
  let autoTimer = 0;
  let autoFetching = false;
  let avail = { sig: '', map: new Map(), ready: false };
  let availToken = 0;
  let availPending = '';
  let showAll = false;

  function tabsHtml() {
    return '<div class="ide-hd-tabs">' +
      '<button type="button" class="ide-hd-tab' + (tab === 'functions' ? ' active' : '') + '" data-act="tab" data-tab="functions">Functions</button>' +
      '<button type="button" class="ide-hd-tab' + (tab === 'board' ? ' active' : '') + '" data-act="tab" data-tab="board">Project board</button>' +
      '<button type="button" class="ide-hd-tab' + (tab === 'automation' ? ' active' : '') + '" data-act="tab" data-tab="automation">Automation</button>' +
    '</div>';
  }

  function mountBots() {
    el.querySelectorAll('.ide-hd-bot').forEach((slot) => {
      slot.replaceChildren(createBot(slot.dataset.bot, slot.dataset.mood, 38));
    });
  }

  function stopAutoPolling() {
    if (autoTimer) {
      clearInterval(autoTimer);
      autoTimer = 0;
    }
  }

  function startAutoPolling() {
    stopAutoPolling();
    autoTimer = setInterval(refreshAutomation, AUTO_POLL_MS);
  }

  async function refreshAvail(fns, sig) {
    const token = ++availToken;
    availPending = sig;
    let map;
    try {
      map = await checkFunctions(currentRepo(), fns);
    } catch (err) {
      map = new Map();
    }
    if (token !== availToken) return;
    availPending = '';
    avail = { sig, map, ready: true };
    if (!el.hidden && tab === 'functions' && !editing) renderList();
  }

  function builtinRowHtml() {
    const repo = currentRepo();
    const off = !repo;
    const busy = busyId === BUILTIN_FN.id;
    let agent = repo ? 'Whole repo: ' + repoName(repo) : 'No repo selected';
    if (busy) agent = 'Running...';
    return '<div class="ide-hd-row' + (off ? ' off' : '') + '" data-id="' + esc(BUILTIN_FN.id) + '" style="--bot:' + botColor(BUILTIN_FN.id) + '">' +
      '<span class="ide-hd-bot" data-bot="' + esc(BUILTIN_FN.id) + '" data-mood="' + (busy ? 'active' : 'idle') + '"></span>' +
      '<div class="ide-hd-info">' +
        '<div class="ide-hd-name">' + esc(BUILTIN_FN.name) + '</div>' +
        '<div class="ide-hd-agent">' + esc(agent) + '</div>' +
      '</div>' +
      '<button type="button" class="ide-hd-run" data-act="run" title="Copy the active repo codebase to the clipboard"' + (off ? ' disabled' : '') + '>' + (busy ? '...' : RUN_ICON) + '</button>' +
    '</div>';
  }

  function renderList() {
    editing = null;
    const fns = listFunctions();
    const sig = availSig(fns);
    if (avail.sig !== sig && availPending !== sig) refreshAvail(fns, sig);
    if (!avail.ready) {
      el.innerHTML =
        tabsHtml() +
        '<div class="ide-hd-list">' + builtinRowHtml() + '<div class="ide-hd-empty">Checking which functions fit this codebase...</div></div>' +
        '<div class="ide-hd-msg' + (msgWarn ? ' warn' : '') + '">' + esc(msg) + '</div>' +
        '<div class="ide-hd-foot"><button type="button" class="ide-hd-add" data-act="new">+ New function</button></div>';
      mountBots();
      return;
    }
    const infoOf = (fn) => avail.map.get(fn.id) || null;
    const usable = (fn) => {
      const info = infoOf(fn);
      return !info || info.ok;
    };
    const hiddenFns = fns.filter((fn) => !usable(fn));
    const shown = showAll ? fns : fns.filter(usable);
    let rows = builtinRowHtml();
    for (const fn of shown) {
      const info = infoOf(fn);
      const off = !!(info && !info.ok);
      const folders = fn.folders || [];
      let sub = folders.length ? folders.join(', ') : 'whole repo';
      if (info && info.ok && info.missing.length) {
        sub = info.found.join(', ') + ' (not found: ' + info.missing.join(', ') + ')';
      }
      const kind = fn.files === false ? 'Folders' : 'Structure';
      const busy = busyId === fn.id;
      let agent = kind + ': ' + sub;
      if (off) agent = 'Not in this codebase: ' + sub;
      if (busy) agent = 'Running...';
      rows += '<div class="ide-hd-row' + (off ? ' off' : '') + '" data-id="' + esc(fn.id) + '" style="--bot:' + botColor(fn.id) + '">' +
        '<span class="ide-hd-bot" data-bot="' + esc(fn.id) + '" data-mood="' + (busy ? 'active' : 'idle') + '"></span>' +
        '<div class="ide-hd-info">' +
          '<div class="ide-hd-name">' + esc(fn.name) + '</div>' +
          '<div class="ide-hd-agent">' + esc(agent) + '</div>' +
        '</div>' +
        '<button type="button" class="ide-hd-run" data-act="run" title="Run and copy to clipboard"' + (off ? ' disabled' : '') + '>' + (busy ? '...' : RUN_ICON) + '</button>' +
        '<button type="button" class="ide-hd-mini" data-act="edit">Edit</button>' +
        '<button type="button" class="ide-hd-mini del" data-act="del">Del</button>' +
      '</div>';
    }
    if (fns.length && !shown.length) {
      rows += '<div class="ide-hd-empty">' + esc('No custom function fits this codebase. ' + hiddenFns.length + ' hidden because their folders were not found.') + '</div>';
    }
    const toggle = hiddenFns.length
      ? '<button type="button" class="ide-hd-mini" data-act="togglehidden">' + (showAll ? 'Hide unavailable' : 'Show hidden (' + hiddenFns.length + ')') + '</button>'
      : '';
    el.innerHTML =
      tabsHtml() +
      '<div class="ide-hd-list">' + rows + '</div>' +
      '<div class="ide-hd-msg' + (msgWarn ? ' warn' : '') + '">' + esc(msg) + '</div>' +
      '<div class="ide-hd-foot">' + toggle + '<button type="button" class="ide-hd-add" data-act="new">+ New function</button></div>';
    mountBots();
  }

  function boardCard(p, index, status) {
    const tickets = wsState.tickets.filter((t) => t.projectId === p.id);
    const done = tickets.filter((t) => t.status === 'complete').length;
    const open = tickets.length - done;
    const pct = tickets.length ? Math.round((done / tickets.length) * 100) : 0;
    let moves = '';
    for (const s of BOARD_STATUSES) {
      if (s === status) continue;
      moves += '<button type="button" class="ide-hd-mini ide-hd-move" data-act="move" data-status="' + s + '" style="--chip:' + BOARD_COLORS[s] + '">' + esc(BOARD_LABELS[s]) + '</button>';
    }
    return '<div class="ide-hd-card" data-id="' + esc(p.id) + '" style="--bot:' + botColor(p.id) + '">' +
      '<div class="ide-hd-card-top">' +
        '<span class="ide-hd-bot" data-bot="' + esc(p.id) + '" data-mood="' + BOARD_MOOD[status] + '"></span>' +
        '<div class="ide-hd-info">' +
          '<div class="ide-hd-name">#' + (index + 1) + ' ' + esc(p.title) + '</div>' +
          '<div class="ide-hd-agent">' + esc(p.status || 'planning') + ' \u00b7 ' + open + ' open / ' + tickets.length + ' tickets</div>' +
        '</div>' +
        '<span class="ide-hd-pill" style="--chip:' + BOARD_COLORS[status] + '">' + esc(BOARD_LABELS[status]) + '</span>' +
      '</div>' +
      '<div class="ide-hd-bar"><div class="ide-hd-bar-fill" style="width:' + pct + '%"></div></div>' +
      (p.boardNote ? '<div class="ide-hd-note">' + esc(p.boardNote) + '</div>' : '') +
      '<div class="ide-hd-moves">' +
        '<span class="ide-hd-moves-lbl">Move to</span>' + moves +
        '<button type="button" class="ide-hd-view" data-act="view" title="Open this project in the Workspace tool">View</button>' +
      '</div>' +
    '</div>';
  }

  function renderBoardView() {
    editing = null;
    let chips = '';
    for (const s of BOARD_STATUSES) {
      const n = getBoardProjects(s).length;
      chips += '<button type="button" class="ide-hd-chip' + (s === boardStatus ? ' on' : '') + '" data-act="chip" data-status="' + s + '" style="--chip:' + BOARD_COLORS[s] + '">' +
        esc(BOARD_LABELS[s]) + '<span class="ide-hd-chip-count">' + n + '</span></button>';
    }
    const items = getBoardProjects(boardStatus);
    let cards = '';
    items.forEach((p, i) => {
      cards += boardCard(p, i, boardStatus);
    });
    const empty = wsState.projects.length
      ? 'Nothing in ' + BOARD_LABELS[boardStatus] + '.'
      : 'No projects yet. Create one in the Workspace tool.';
    el.innerHTML =
      tabsHtml() +
      '<div class="ide-hd-list">' + (cards || '<div class="ide-hd-empty">' + esc(empty) + '</div>') + '</div>' +
      '<div class="ide-hd-msg' + (msgWarn ? ' warn' : '') + '">' + esc(msg) + '</div>' +
      '<div class="ide-hd-chips">' + chips + '</div>';
    mountBots();
  }

  async function renderBoard() {
    editing = null;
    const token = ++boardToken;
    el.innerHTML = tabsHtml() + '<div class="ide-hd-list"><div class="ide-hd-empty">Loading board...</div></div>';
    try {
      await flushSave();
      await loadAll();
    } catch (err) {
      msg = err && err.message ? err.message : 'Could not load the board.';
      msgWarn = true;
    }
    if (token !== boardToken || tab !== 'board' || editing) return;
    renderBoardView();
  }

  function autoCategory(ticket) {
    try {
      return categoryOf(ticket.state);
    } catch (err) {
      return 'done';
    }
  }

  function autoStepLine(ticket) {
    try {
      const flow = computeSteps(ticket);
      const step = flow.steps[flow.current];
      return 'Step ' + (flow.current + 1) + ' of ' + flow.steps.length + ' \u00b7 ' + step.def.label;
    } catch (err) {
      return '';
    }
  }

  function autoRow(ticket) {
    const category = autoCategory(ticket);
    const color = AUTO_CATEGORY_COLORS[category] || '#8b949e';
    let mood = 'idle';
    try {
      mood = botMood(ticket.state);
    } catch (err) {
      mood = 'idle';
    }
    let label = String(ticket.state || '');
    try {
      label = stateLabel(ticket.state);
    } catch (err) {
      label = String(ticket.state || '');
    }
    let ago = '';
    try {
      ago = timeAgo(ticket.updatedAt);
    } catch (err) {
      ago = '';
    }
    const parts = [ticket.repoName, autoStepLine(ticket), ago].filter(Boolean);
    return '<div class="ide-hd-row" data-id="' + esc(ticket.id) + '" style="--bot:' + botColor(ticket.id) + '">' +
      '<span class="ide-hd-bot" data-bot="' + esc(ticket.id) + '" data-mood="' + esc(mood) + '"></span>' +
      '<div class="ide-hd-info">' +
        '<div class="ide-hd-name">' + esc(ticket.title || ticket.repoName || ticket.id) + '</div>' +
        '<div class="ide-hd-agent">' + esc(parts.join(' \u00b7 ')) + '</div>' +
        (ticket.error ? '<div class="ide-hd-note">' + esc(ticket.error) + '</div>' : '') +
      '</div>' +
      '<span class="ide-hd-pill" style="--chip:' + color + '">' + esc(label) + '</span>' +
    '</div>';
  }

  async function openAutomationPage(newTicket) {
    try {
      const mod = await import('../../automationTool/index.js');
      if (newTicket) mod.requestNewTicket();
      document.dispatchEvent(new CustomEvent('automation:open', { detail: {} }));
      opts.onClose();
    } catch (err) {
      msg = err && err.message ? err.message : 'Could not open the Automation page.';
      msgWarn = true;
      renderAutomationView();
    }
  }

  function renderAutomationView() {
    editing = null;
    const previousList = el.querySelector('.ide-hd-list[data-filter]');
    const previousScroll = previousList && previousList.dataset.filter === autoFilter ? previousList.scrollTop : 0;
    const sorted = autoTickets.slice().sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0));
    const groups = [
      { label: 'Running', color: AUTO_CATEGORY_COLORS.active, items: sorted.filter((t) => autoCategory(t) === 'active') },
      { label: 'Ready to review', color: AUTO_CATEGORY_COLORS.review, items: sorted.filter((t) => autoCategory(t) === 'review') },
      { label: 'Errors', color: AUTO_CATEGORY_COLORS.failed, items: sorted.filter((t) => autoCategory(t) === 'failed' && t.state !== 'cancelled') },
    ].filter((group) => group.items.length);
    const currentCount = groups.reduce((total, group) => total + group.items.length, 0);
    let chips = '';
    for (const f of AUTO_FILTERS) {
      const isCurrent = f.key === 'active';
      let n = sorted.length;
      if (isCurrent) n = currentCount;
      else if (f.key !== 'all') n = sorted.filter((t) => autoCategory(t) === f.key).length;
      chips += '<button type="button" class="ide-hd-chip' + (f.key === autoFilter ? ' on' : '') + '" data-act="achip" data-filter="' + f.key + '" style="--chip:' + f.color + '">' +
        esc(isCurrent ? 'Current' : f.label) + '<span class="ide-hd-chip-count">' + n + '</span></button>';
    }
    let rows = '';
    if (autoFilter === 'active') {
      for (const group of groups) {
        rows += '<div class="ide-hd-section" style="--chip:' + group.color + '">' + esc(group.label) +
          '<span class="ide-hd-chip-count">' + group.items.length + '</span></div>';
        for (const t of group.items) rows += autoRow(t);
      }
    } else {
      const shown = autoFilter === 'all' ? sorted : sorted.filter((t) => autoCategory(t) === autoFilter);
      for (const t of shown) rows += autoRow(t);
    }
    const activeFilter = AUTO_FILTERS.find((f) => f.key === autoFilter);
    let empty = 'No automation tickets yet.';
    if (sorted.length) {
      empty = autoFilter === 'active'
        ? 'Nothing running, ready to review or in error.'
        : 'Nothing in ' + (activeFilter ? activeFilter.label : 'this view') + '.';
    }
    el.innerHTML =
      tabsHtml() +
      '<div class="ide-hd-list" data-filter="' + esc(autoFilter) + '">' + (rows || '<div class="ide-hd-empty">' + esc(empty) + '</div>') + '</div>' +
      '<div class="ide-hd-msg' + (msgWarn ? ' warn' : '') + '">' + esc(msg) + '</div>' +
      '<div class="ide-hd-chips">' + chips + '</div>' +
      '<div class="ide-hd-foot">' +
        '<button type="button" class="ide-hd-mini" data-act="auto-page">Open Automation page</button>' +
        '<button type="button" class="ide-hd-add" data-act="auto-new">+ Add ticket</button>' +
      '</div>';
    el.querySelector('[data-act="auto-page"]').addEventListener('click', () => openAutomationPage(false));
    el.querySelector('[data-act="auto-new"]').addEventListener('click', () => openAutomationPage(true));
    el.querySelectorAll('.ide-hd-list .ide-hd-row').forEach((row) => {
      const openTicket = () => {
        document.dispatchEvent(new CustomEvent('automation:open', { detail: { ticketId: row.dataset.id } }));
        opts.onClose();
      };
      row.style.cursor = 'pointer';
      row.title = 'Open ticket details';
      row.tabIndex = 0;
      row.setAttribute('role', 'button');
      row.addEventListener('click', openTicket);
      row.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        openTicket();
      });
    });
    mountBots();
    el.querySelector('.ide-hd-list').scrollTop = previousScroll;
  }

  async function fetchAutomation() {
    const api = window.electronAPI && window.electronAPI.automationTickets;
    if (!api || typeof api.list !== 'function') throw new Error('Automation tool is not available.');
    const res = await api.list({});
    if (!res || !res.ok) throw new Error((res && res.error) || 'Could not load tickets.');
    autoTickets = Array.isArray(res.tickets) ? res.tickets : [];
  }

  async function refreshAutomation() {
    if (autoFetching || tab !== 'automation' || el.hidden || editing) return;
    autoFetching = true;
    try {
      await fetchAutomation();
      msg = '';
      msgWarn = false;
    } catch (err) {
      msg = err && err.message ? err.message : 'Could not load tickets.';
      msgWarn = true;
    } finally {
      autoFetching = false;
    }
    if (tab !== 'automation' || el.hidden || editing) return;
    renderAutomationView();
  }

  async function renderAutomation() {
    editing = null;
    const token = ++autoToken;
    el.innerHTML = tabsHtml() + '<div class="ide-hd-list"><div class="ide-hd-empty">Loading automations...</div></div>';
    try {
      await fetchAutomation();
      msg = '';
      msgWarn = false;
    } catch (err) {
      msg = err && err.message ? err.message : 'Could not load tickets.';
      msgWarn = true;
    }
    if (token !== autoToken || tab !== 'automation' || editing) return;
    renderAutomationView();
    startAutoPolling();
  }

  function render() {
    stopAutoPolling();
    if (tab === 'board') renderBoard();
    else if (tab === 'automation') renderAutomation();
    else renderList();
  }

  function renderEditor(fn, isNew) {
    stopAutoPolling();
    editing = { fn, isNew };
    el.innerHTML =
      '<div class="ide-hd-head">' + (isNew ? 'New function' : 'Edit function') + '</div>' +
      '<div class="ide-hd-form">' +
        '<label class="ide-hd-lbl">Name</label>' +
        '<input class="ide-hd-in ide-hd-in-name" type="text" spellcheck="false" autocomplete="off" value="' + esc(fn.name) + '" />' +
        '<label class="ide-hd-lbl">Type</label>' +
        '<div class="ide-hd-type">Structure mode (box-drawing tree, copied to clipboard)</div>' +
        '<label class="ide-hd-lbl">Folders (one per line or comma separated, empty = whole repo)</label>' +
        '<textarea class="ide-hd-in ide-hd-in-folders" rows="3" spellcheck="false">' + esc((fn.folders || []).join('\n')) + '</textarea>' +
        '<label class="ide-hd-chk"><input type="checkbox" class="ide-hd-in-onlyfolders"' + (fn.files === false ? ' checked' : '') + ' /> Folders only (hide files)</label>' +
      '</div>' +
      '<div class="ide-hd-msg warn"></div>' +
      '<div class="ide-hd-foot">' +
        '<button type="button" class="ide-hd-mini" data-act="cancel">Cancel</button>' +
        '<button type="button" class="ide-hd-add" data-act="save">Save</button>' +
      '</div>';
    const nameIn = el.querySelector('.ide-hd-in-name');
    if (nameIn) nameIn.focus();
  }

  function saveEditor() {
    if (!editing) return;
    const name = el.querySelector('.ide-hd-in-name').value.trim();
    if (!name) {
      const m = el.querySelector('.ide-hd-msg');
      m.textContent = 'Name cannot be empty.';
      return;
    }
    const folders = parseFolders(el.querySelector('.ide-hd-in-folders').value);
    const onlyFolders = el.querySelector('.ide-hd-in-onlyfolders').checked;
    saveFunction({ id: editing.fn.id, name, type: 'structure', folders, files: !onlyFolders });
    msg = '';
    msgWarn = false;
    renderList();
  }

  async function runRow(id) {
    const fn = id === BUILTIN_FN.id ? BUILTIN_FN : listFunctions().find((x) => x.id === id);
    if (!fn || busyId) return;
    busyId = id;
    msg = 'Running...';
    msgWarn = false;
    renderList();
    let res;
    try {
      res = await opts.onRun(fn);
    } catch (err) {
      res = { ok: false, msg: err && err.message ? err.message : 'Run failed' };
    }
    busyId = '';
    msg = res.msg || '';
    msgWarn = !res.ok || !!res.warn;
    if (!editing && tab === 'functions') renderList();
    if (opts.onResult) opts.onResult(res);
  }

  function moveProject(id, status) {
    try {
      setProjectBoardStatus(id, status);
      msg = 'Moved to ' + BOARD_LABELS[status] + '.';
      msgWarn = false;
    } catch (err) {
      msg = err && err.message ? err.message : 'Could not move the project.';
      msgWarn = true;
    }
    renderBoardView();
  }

  async function viewProject(id) {
    try {
      await flushSave();
      const mod = await import('../../workspace/workspaceRenderer.js');
      mod.ensurePanel();
      mod.navigateToProject(id);
      const container = document.getElementById('workspaceContainer');
      if (container) container.classList.add('open');
      opts.onClose();
    } catch (err) {
      msg = err && err.message ? err.message : 'Could not open the Workspace tool.';
      msgWarn = true;
      renderBoardView();
    }
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const row = b.closest('[data-id]');
    const id = row ? row.dataset.id : '';
    if (act === 'tab') {
      const next = b.dataset.tab;
      tab = next === 'board' || next === 'automation' ? next : 'functions';
      msg = '';
      msgWarn = false;
      render();
      return;
    }
    if (act === 'togglehidden') {
      showAll = !showAll;
      renderList();
      return;
    }
    if (act === 'chip') {
      boardStatus = b.dataset.status;
      msg = '';
      msgWarn = false;
      renderBoardView();
      return;
    }
    if (act === 'achip') {
      autoFilter = b.dataset.filter || 'active';
      renderAutomationView();
      return;
    }
    if (act === 'move') {
      moveProject(id, b.dataset.status);
      return;
    }
    if (act === 'view') {
      viewProject(id);
      return;
    }
    if (act === 'run') {
      runRow(id);
      return;
    }
    if (act === 'new') {
      renderEditor({ id: newId(), name: 'get codebase', type: 'structure', folders: ['backend', 'frontend'], files: true }, true);
      return;
    }
    if (act === 'edit') {
      const fn = listFunctions().find((x) => x.id === id);
      if (fn) renderEditor(fn, false);
      return;
    }
    if (act === 'del') {
      const fn = listFunctions().find((x) => x.id === id);
      if (fn && window.confirm('Delete "' + fn.name + '"?')) {
        removeFunction(id);
        msg = '';
        renderList();
      }
      return;
    }
    if (act === 'cancel') {
      renderList();
      return;
    }
    if (act === 'save') saveEditor();
  });

  el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      if (editing) renderList();
      else opts.onClose();
      return;
    }
    if (e.key === 'Enter' && editing && e.target.classList.contains('ide-hd-in-name')) {
      e.preventDefault();
      saveEditor();
    }
  });

  document.addEventListener('repo:switched', () => {
    avail = { sig: '', map: new Map(), ready: false };
    availPending = '';
    showAll = false;
    resetAvailability();
    if (!el.hidden && tab === 'functions' && !editing) renderList();
  });

  renderList();

  return {
    el,
    isOpen: () => !el.hidden,
    open: () => {
      el.hidden = false;
      resetAvailability();
      avail.sig = '';
      if (!editing) render();
    },
    close: () => {
      el.hidden = true;
      stopAutoPolling();
    },
  };
}