import { listFunctions, saveFunction, removeFunction, newId, parseFolders } from './store.js';
import { createBot, botColor } from '../../automationTool/pixelBot.js';
import { onTicketEvent } from '../../automationTool/badge.js';
import { loadAutomationTickets, automationViewHtml } from './automationTab.js';
import { state as wsState, loadAll, flushSave } from '../../workspace/workspaceStore.js';
import {
  BOARD_STATUSES,
  BOARD_LABELS,
  BOARD_COLORS,
  getBoardProjects,
  setProjectBoardStatus,
} from '../../workspace/projectManager.js';

const RUN_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor"><path d="M4 2.5v11l9-5.5z"/></svg>';

const AUTO_REFRESH_MS = 15000;

const BOARD_MOOD = {
  focus: 'active',
  next: 'idle',
  backlog: 'idle',
  hold: 'waiting',
  done: 'done',
};

const TABS = [
  { key: 'functions', label: 'Functions' },
  { key: 'board', label: 'Project board' },
  { key: 'automation', label: 'Automation' },
];

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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

  function tabsHtml() {
    let buttons = '';
    for (const item of TABS) {
      buttons += '<button type="button" class="ide-hd-tab' + (tab === item.key ? ' active' : '') + '" data-act="tab" data-tab="' + item.key + '">' + item.label + '</button>';
    }
    return '<div class="ide-hd-tabs">' + buttons + '</div>';
  }

  function mountBots() {
    el.querySelectorAll('.ide-hd-bot').forEach((slot) => {
      slot.replaceChildren(createBot(slot.dataset.bot, slot.dataset.mood, 38));
    });
  }

  function renderList() {
    editing = null;
    const fns = listFunctions();
    let rows = '';
    for (const fn of fns) {
      const sub = fn.folders && fn.folders.length ? fn.folders.join(', ') : 'whole repo';
      const kind = fn.files === false ? 'Folders' : 'Structure';
      const busy = busyId === fn.id;
      rows += '<div class="ide-hd-row" data-id="' + esc(fn.id) + '" style="--bot:' + botColor(fn.id) + '">' +
        '<span class="ide-hd-bot" data-bot="' + esc(fn.id) + '" data-mood="' + (busy ? 'active' : 'idle') + '"></span>' +
        '<div class="ide-hd-info">' +
          '<div class="ide-hd-name">' + esc(fn.name) + '</div>' +
          '<div class="ide-hd-agent">' + (busy ? 'Running...' : kind + ': ' + esc(sub)) + '</div>' +
        '</div>' +
        '<button type="button" class="ide-hd-run" data-act="run" title="Run and copy to clipboard">' + (busy ? '...' : RUN_ICON) + '</button>' +
        '<button type="button" class="ide-hd-mini" data-act="edit">Edit</button>' +
        '<button type="button" class="ide-hd-mini del" data-act="del">Del</button>' +
      '</div>';
    }
    el.innerHTML =
      tabsHtml() +
      '<div class="ide-hd-list">' + (rows || '<div class="ide-hd-empty">No functions yet.</div>') + '</div>' +
      '<div class="ide-hd-msg' + (msgWarn ? ' warn' : '') + '">' + esc(msg) + '</div>' +
      '<div class="ide-hd-foot"><button type="button" class="ide-hd-add" data-act="new">+ New function</button></div>';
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

  function renderAutomationView() {
    editing = null;
    const previous = el.querySelector('.ide-hd-list');
    const scroll = previous ? previous.scrollTop : 0;
    const view = automationViewHtml(autoTickets, autoFilter);
    el.innerHTML =
      tabsHtml() +
      '<div class="ide-hd-list">' + view.list + '</div>' +
      '<div class="ide-hd-msg' + (msgWarn ? ' warn' : '') + '">' + esc(msg) + '</div>' +
      '<div class="ide-hd-chips">' + view.chips + '</div>' +
      '<div class="ide-hd-foot"><button type="button" class="ide-hd-add" data-act="auto-page">Open Automation page</button></div>';
    el.querySelector('.ide-hd-list').scrollTop = scroll;
    mountBots();
  }

  async function renderAutomation(silent) {
    editing = null;
    const token = ++autoToken;
    if (!silent) {
      el.innerHTML = tabsHtml() + '<div class="ide-hd-list"><div class="ide-hd-empty">Loading automation...</div></div>';
    }
    try {
      const tickets = await loadAutomationTickets();
      if (token !== autoToken) return;
      autoTickets = tickets;
      msg = '';
      msgWarn = false;
    } catch (err) {
      if (token !== autoToken) return;
      msg = err && err.message ? err.message : 'Could not load automation tickets.';
      msgWarn = true;
    }
    if (tab !== 'automation' || editing) return;
    renderAutomationView();
  }

  function isAutomationVisible() {
    return !el.hidden && tab === 'automation' && !editing;
  }

  function scheduleAutomationRefresh() {
    if (autoTimer || !isAutomationVisible()) return;
    autoTimer = setTimeout(() => {
      autoTimer = 0;
      if (isAutomationVisible()) renderAutomation(true);
    }, 300);
  }

  function render() {
    if (tab === 'board') renderBoard();
    else if (tab === 'automation') renderAutomation(false);
    else renderList();
  }

  function renderEditor(fn, isNew) {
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
    const fn = listFunctions().find((x) => x.id === id);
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

  function openAutomationPage(ticketId) {
    opts.onClose();
    document.dispatchEvent(new CustomEvent('automation:open', { detail: { ticketId: ticketId || '' } }));
  }

  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    const row = b.closest('[data-id]');
    const id = row ? row.dataset.id : '';
    if (act === 'tab') {
      tab = TABS.some((item) => item.key === b.dataset.tab) ? b.dataset.tab : 'functions';
      msg = '';
      msgWarn = false;
      render();
      return;
    }
    if (act === 'chip') {
      boardStatus = b.dataset.status;
      msg = '';
      msgWarn = false;
      renderBoardView();
      return;
    }
    if (act === 'auto-chip') {
      autoFilter = b.dataset.status;
      renderAutomationView();
      return;
    }
    if (act === 'auto-view') {
      openAutomationPage(id);
      return;
    }
    if (act === 'auto-page') {
      openAutomationPage('');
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

  onTicketEvent(scheduleAutomationRefresh);
  setInterval(scheduleAutomationRefresh, AUTO_REFRESH_MS);

  renderList();

  return {
    el,
    isOpen: () => !el.hidden,
    open: () => {
      el.hidden = false;
      if (!editing) render();
    },
    close: () => {
      el.hidden = true;
    },
  };
}