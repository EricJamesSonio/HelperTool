/**
 * workspaceRenderer.js
 * ─────────────────────
 * All UI rendering. No business logic — imports managers for data/mutations.
 */

import { state, genId, markDirty }                                from './workspaceStore.js';
import { getAllProjects, createProject, updateProject, deleteProject,
         assignWorkerToProject, removeWorkerFromProject,
         PROJECT_STATUSES, getProjectById, getProjectByRepoPath }                       from './projectManager.js';
import { getAllWorkers, createWorker, updateWorker, deleteWorker,
         WORKER_ROLES }                                           from './workerManager.js';
import { getTicketsByProject, createTicket, updateTicket,
         updateTicketStatus, deleteTicket, TICKET_STATUSES,
         TICKET_PRIORITIES, STATUS_COLORS, PRIORITY_COLORS }      from './ticketManager.js';
import { confirmDialog }                                          from '../utils/confirmDialog.js';
import { showToast }                                             from '../codebaseManager.js';
import { open, close as closePicker, isOpen, selectNext, selectPrev, confirmSelection, ensureTreeLoaded } from '../codeswampUI/filePicker.js';
import { toggleItem, addKit, addItemToKit, removeKit,
         removeItem, updateItemDetails, getKitProgress,
         isItemChecked, getItemPrompt, getStageMeta,
         ensureDefaultKits }                                    from './buildKitManager.js';
import { openModal, buildModal } from '../utils/uiModal.js';
import { LOG_RETENTION_DAYS }    from './workspaceStore.js';
import { BOARD_STATUSES, BOARD_LABELS, BOARD_COLORS, getBoardProjects,
moveProjectOnBoard, setProjectBoardStatus,
setProjectBoardNote }                                  from './projectManager.js';
import { loadAll, flushSave } from './workspaceStore.js';




// ─── SVG Icons ───────────────────────────────────────────────────────────────

const ICON_HOME = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l7-7 7 7"/><path d="M5 7v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V7"/></svg>';
const ICON_PROJECTS = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 6a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2z"/></svg>';
const ICON_WORKERS = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M7 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/><path d="M14 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"/><path d="M1 18v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/><path d="M14 14a4 4 0 0 1 4 4v2"/></svg>';
const ICON_LOGS = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="12" height="15" rx="2"/><path d="M8 1v4h4V1"/><path d="M7 9h6"/><path d="M7 12h6"/><path d="M7 15h4"/></svg>';
const ICON_ARROW_RIGHT = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 10h10"/><path d="m10 5 5 5-5 5"/></svg>';
const ICON_EDIT = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15.5 3.5a2.12 2.12 0 0 1 3 3L5.5 19l-4 1 1-4Z"/></svg>';
const ICON_DELETE = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h14"/><path d="M7 5V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/><path d="M5 5v11a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V5"/></svg>';
const ICON_DATABASE = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="10" cy="4" rx="7" ry="2"/><path d="M3 4v12c0 1.1 3.1 2 7 2s7-.9 7-2V4"/><path d="M3 10c0 1.1 3.1 2 7 2s7-.9 7-2"/></svg>';
const ICON_FOLDER_OPEN = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 7v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2H9L7 4H4a2 2 0 0 0-2 2v1z"/></svg>';
const ICON_PLANNING = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4a2 2 0 0 1 2-2h4.5L15 7.5V16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M10.5 2v5.5H16"/><path d="M7 11h4"/><path d="M7 14h4"/></svg>';
const ICON_TICKET = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><path d="M8 8h4"/><path d="M8 11h4"/><path d="M8 14h2"/></svg>';
const ICON_PLUS = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4v12"/><path d="M4 10h12"/></svg>';
const ICON_CODEBASE = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h12v12H4z"/><path d="M8 8h4"/><path d="M8 11h4"/><path d="M8 14h2"/></svg>';
const ICON_DESIGN = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="3"/><path d="M10 2v8"/><path d="M10 10a4 4 0 0 1 4 4"/><path d="M2 10h6"/><path d="M12 10h6"/></svg>';
const ICON_GEAR = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="3"/><path d="M10 1v3"/><path d="M10 16v3"/><path d="M3.5 3.5l2 2"/><path d="M14.5 14.5l2 2"/><path d="M1 10h3"/><path d="M16 10h3"/><path d="M3.5 16.5l2-2"/><path d="M14.5 5.5l2-2"/></svg>';
const ICON_BACK = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 10H5"/><path d="m10 5-5 5 5 5"/></svg>';
const ICON_REMOVE = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5l10 10"/><path d="M15 5L5 15"/></svg>';
const ICON_REPO = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M16 3H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10"/><path d="M10 17V3"/><path d="M6 7h4"/><path d="M6 11h4"/></svg>';
const ICON_CHECKLIST = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="14" height="14" rx="2"/><path d="M7 10l2 2 4-4"/></svg>';
const ICON_CHECK = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10l4 4 8-8"/></svg>';
const ICON_DASH = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 10h10"/></svg>';
const ICON_BOARD = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="4" height="14" rx="1"/><rect x="8" y="3" width="4" height="9" rx="1"/><rect x="13" y="3" width="4" height="11" rx="1"/></svg>';
const ICON_UP = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 16V4"/><path d="m5 9 5-5 5 5"/></svg>';
const ICON_DOWN = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4v12"/><path d="m5 11 5 5 5-5"/></svg>';


// ─── @-mention file picker helpers ────────────────────────────────────────────

async function _handleAtMention(textarea, repoPath) {
  const val = textarea.value;
  const cursorPos = textarea.selectionStart;
  const atIdx = val.lastIndexOf('@', cursorPos);
  if (atIdx === -1 || atIdx < val.lastIndexOf(' ', cursorPos)) {
    if (isOpen()) closePicker();
    return;
  }
  const query = val.slice(atIdx + 1, cursorPos);
  if (query.length > 50) {
    if (isOpen()) closePicker();
    return;
  }
  let effectivePath = repoPath;
  if (!effectivePath) {
    try {
      const active = await window.electronAPI.getActiveProject?.();
      if (active?.repoPath) effectivePath = active.repoPath;
    } catch {}
  }
  if (effectivePath) {
    ensureTreeLoaded(effectivePath).then(() => open(query, textarea));
  }
}

function _handlePickerKeys(e, textarea) {
  if (e.key === 'Enter' && !e.shiftKey && isOpen()) { e.preventDefault(); confirmSelection(textarea); return; }
  if (e.key === 'Escape' && isOpen()) { e.preventDefault(); closePicker(); return; }
  if (e.key === 'ArrowDown' && isOpen()) { e.preventDefault(); selectNext(); return; }
  if (e.key === 'ArrowUp' && isOpen()) { e.preventDefault(); selectPrev(); return; }
  if (e.key === 'Tab' && isOpen()) { e.preventDefault(); confirmSelection(textarea); return; }
}

function _wireFilePicker(textarea, repoPath) {
  textarea.addEventListener('input', () => _handleAtMention(textarea, repoPath));
  textarea.addEventListener('keydown', e => _handlePickerKeys(e, textarea));
  if (textarea.parentElement && getComputedStyle(textarea.parentElement).position === 'static') {
    textarea.parentElement.style.position = 'relative';
  }
}

// ─── Nav state ────────────────────────────────────────────────────────────────

let _view            = 'home';
let _selectedProject = null;
let _projectTab      = 'overview';
let _selectedNoteId  = null;

// ─── Entry ────────────────────────────────────────────────────────────────────

export function ensurePanel() {
  if (document.getElementById('workspaceContainer')) return;
  const el = document.createElement('div');
  el.id        = 'workspaceContainer';
  el.className = 'workspace-container';
  el.innerHTML = `
    <div class="workspace-content">
      <nav class="workspace-navbar" id="workspaceNavbar"></nav>
      <div class="workspace-body" id="workspaceBody"></div>
    </div>
  `;
  document.body.appendChild(el);
}

export function navigateToProject(projectId) {
  const p = getProjectById(projectId);
  if (!p) return;
  _selectedProject = p;
  _projectTab = 'overview';
  _view = 'project-details';
  render();
}

export function render() {
  _renderNavbar();
  _renderBody();
}

// ─── Navbar ───────────────────────────────────────────────────────────────────

function _renderNavbar() {
  const nav = document.getElementById('workspaceNavbar');
  if (!nav) return;

  nav.innerHTML = `
    ${_view !== 'home' ? `<button class="workspace-back-btn" id="wsBackBtn">${ICON_BACK} Back</button>` : ''}
    <h1 class="workspace-title">${_getNavTitle()}</h1>
    <div class="workspace-navbar-right">
      ${_view === 'home' ? `
        <button class="workspace-nav-chip" data-goto="board">${ICON_BOARD} Project Board</button>
        <button class="workspace-nav-chip" data-goto="projects">${ICON_PROJECTS} Projects</button>
        <button class="workspace-nav-chip" data-goto="workers">${ICON_WORKERS} Workers</button>
        <button class="workspace-nav-chip" data-goto="logs">${ICON_LOGS} Logs</button>
        <button class="workspace-nav-chip" data-backup="export" title="Export workspace, secrets and notes to one backup file">${ICON_UP} Export</button>
        <button class="workspace-nav-chip" data-backup="import" title="Import a backup file exported from this tool">${ICON_DOWN} Import</button>
      ` : ''}
      <button class="workspace-close-btn" id="wsCloseBtn">${ICON_REMOVE}</button>
    </div>
  `;

  nav.querySelectorAll('[data-goto]').forEach(btn =>
    btn.addEventListener('click', () => { _view = btn.dataset.goto; render(); })
  );
  nav.querySelectorAll('[data-backup]').forEach(btn =>
    btn.addEventListener('click', () => _runBackup(btn.dataset.backup))
  );
  nav.querySelector('#wsBackBtn')?.addEventListener('click', () => {
    if (_view === 'project-details') { _view = 'projects'; _selectedProject = null; }
    else { _view = 'home'; }
    render();
  });
  nav.querySelector('#wsCloseBtn')?.addEventListener('click', () =>
    document.getElementById('workspaceContainer')?.classList.remove('open')
  );
}

function _getNavTitle() {
  switch (_view) {
    case 'home':           return `${ICON_HOME} Workspace`;
    case 'board':          return `${ICON_BOARD} Project Board`;
    case 'projects':       return `${ICON_PROJECTS} Projects`;
    case 'workers':        return `${ICON_WORKERS} Workers`;
    case 'logs':           return `${ICON_LOGS} Global Logs`;
    case 'project-details':return _selectedProject ? `${ICON_PROJECTS} ${_selectedProject.title}` : `${ICON_PROJECTS} Project`;
    default:               return 'Workspace';
  }
}
async function _runBackup(kind) {
  try {
    if (kind === 'export') {
      const ok = await confirmDialog('The backup file contains your secrets in plain text. Keep it somewhere safe. Export now?');
      if (!ok) return;
      await flushSave();
      const res = await window.electronAPI.workspaceExportBackup();
      if (!res || res.canceled) return;
      if (!res.ok) { showToast('Export failed: ' + (res.error || 'unknown error'), 'error', 5000); return; }
      const c = res.counts;
      showToast('Backup saved: ' + c.projects + ' projects, ' + c.workers + ' workers, ' + c.tickets + ' tickets, '
        + c.secrets + ' secrets, ' + c.notes + ' notes', 'success', 4500);
      return;
    }

    const ok = await confirmDialog('Import a backup file? New items are added, matching items are updated, and exact duplicates are skipped.');
    if (!ok) return;
    const res = await window.electronAPI.workspaceImportBackup();
    if (!res || res.canceled) return;
    if (!res.ok) { showToast('Import failed: ' + (res.error || 'unknown error'), 'error', 5000); return; }
    await loadAll();
    render();
    const summary = res.summary || {};
    const total = (field) => Object.values(summary).reduce((n, s) => n + (s[field] || 0), 0);
    let msg = 'Import done: ' + total('added') + ' added, ' + total('updated') + ' updated, ' + total('skipped') + ' skipped';
    if (res.passwordAdopted) msg += ' · backup password adopted';
    if (res.passwordKept) msg += ' · existing password kept';
    showToast(msg, 'success', 5000);
  } catch (err) {
    console.error('[Workspace] backup failed:', err);
    showToast('Backup action failed: ' + err.message, 'error', 5000);
  }
}


// ─── Body dispatcher ──────────────────────────────────────────────────────────

function _renderBody() {
  const body = document.getElementById('workspaceBody');
  if (!body) return;
  body.innerHTML = '';
  switch (_view) {
    case 'home':            _renderHome(body);           break;
    case 'board':           _renderProjectBoard(body);   break;
    case 'projects':        _renderProjectsList(body);   break;
    case 'workers':         _renderWorkersList(body);    break;
    case 'logs':            _renderGlobalLogs(body);     break;
    case 'project-details': _renderProjectDetails(body); break;
  }
}
function _renderProjectBoard(body) {
  const bar = document.createElement('div');
  bar.className = 'ui-toolbar';
  bar.innerHTML = `
    <span class="ui-toolbar-title">Project Board</span>
    <span class="ui-count">${state.projects.length}</span>
    <span class="ui-spacer"></span>
    <span class="ui-hint">The top card in each column is the one to do first</span>
  `;
  body.appendChild(bar);

  if (state.projects.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'ui-empty';
    empty.textContent = 'No projects yet. Create one in Projects first.';
    body.appendChild(empty);
    return;
  }

  const board = document.createElement('div');
  board.className = 'ws-kanban-board ws-pboard';

  BOARD_STATUSES.forEach(status => {
    const projects = getBoardProjects(status);
    const col = document.createElement('div');
    col.className = 'ws-kanban-col';
    col.innerHTML = `
      <div class="ws-kanban-col-header" style="border-top-color:${BOARD_COLORS[status]}">
        <span class="ws-kanban-col-title">${BOARD_LABELS[status]}</span>
        <span class="ws-kanban-col-count">${projects.length}</span>
      </div>
      <div class="ws-kanban-col-body"></div>
    `;
    const colBody = col.querySelector('.ws-kanban-col-body');
    if (projects.length === 0) {
      const hint = document.createElement('div');
      hint.className = 'ws-pboard-empty';
      hint.textContent = 'Nothing here';
      colBody.appendChild(hint);
    }
    projects.forEach((p, i) => colBody.appendChild(_buildBoardCard(p, i, projects.length, status)));
    board.appendChild(col);
  });

  body.appendChild(board);
}

function _buildBoardCard(project, index, count, status) {
  const tickets  = getTicketsByProject(project.id);
  const done     = tickets.filter(t => t.status === 'complete').length;
  const open     = tickets.length - done;
  const progress = tickets.length ? Math.round((done / tickets.length) * 100) : 0;

  const card = document.createElement('div');
  card.className = 'ws-pboard-card';
  card.style.setProperty('--pb-color', BOARD_COLORS[status]);
  card.innerHTML = `
    <div class="ws-pboard-card-top">
      <span class="ws-pboard-rank">#${index + 1}</span>
      <span class="ws-pboard-title" title="Open project">${_esc(project.title)}</span>
      <div class="ws-pboard-move">
        <button class="ws-pboard-move-btn" data-dir="up" title="Move up" ${index === 0 ? 'disabled' : ''}>${ICON_UP}</button>
        <button class="ws-pboard-move-btn" data-dir="down" title="Move down" ${index === count - 1 ? 'disabled' : ''}>${ICON_DOWN}</button>
      </div>
    </div>
    ${project.description ? `<div class="ws-pboard-desc">${_esc(project.description)}</div>` : ''}
    <div class="ws-pboard-meta">
      <span class="ws-project-status-badge ws-status-${project.status}">${_esc(project.status)}</span>
      <span>${ICON_TICKET} ${open} open / ${tickets.length}</span>
    </div>
    <div class="ws-progress-bar-wrap"><div class="ws-progress-bar" style="width:${progress}%"></div></div>
    <input type="text" class="workspace-input ws-pboard-note" placeholder="Why / next step..." value="${_esc(project.boardNote || '')}" />
    <div class="ws-pboard-footer">
      <select class="ws-kanban-status-select">
        ${BOARD_STATUSES.map(s => `<option value="${s}" ${s === status ? 'selected' : ''}>${BOARD_LABELS[s]}</option>`).join('')}
      </select>
      <button class="ws-pboard-open">${ICON_ARROW_RIGHT} Open</button>
    </div>
  `;

  const openProject = () => {
    _selectedProject = getProjectById(project.id);
    _projectTab = 'overview';
    _view = 'project-details';
    render();
  };

  card.querySelector('.ws-pboard-title').addEventListener('click', openProject);
  card.querySelector('.ws-pboard-open').addEventListener('click', openProject);

  card.querySelectorAll('.ws-pboard-move-btn').forEach(btn =>
    btn.addEventListener('click', e => {
      e.stopPropagation();
      moveProjectOnBoard(project.id, btn.dataset.dir);
      render();
    })
  );

  card.querySelector('.ws-kanban-status-select').addEventListener('change', e => {
    setProjectBoardStatus(project.id, e.target.value);
    render();
  });

  card.querySelector('.ws-pboard-note').addEventListener('change', e => {
    setProjectBoardNote(project.id, e.target.value);
  });

  return card;
}


// ─── HOME ─────────────────────────────────────────────────────────────────────

function _renderHome(body) {
  const activeTickets   = state.tickets.filter(t => !['complete','backlog'].includes(t.status)).length;
  const completeTickets = state.tickets.filter(t => t.status === 'complete').length;
  const activeProjects  = state.projects.filter(p => p.status === 'in-progress').length;
  const totalTickets    = state.tickets.length;
  const completePct     = totalTickets ? Math.round((completeTickets / totalTickets) * 100) : 0;

  // Recent logs (last 4)
  const recentLogs = state.globalLogs.slice(0, 4);

  body.innerHTML = `
    <div class="ws-home-layout">

      <!-- Left column: stats + nav cards -->
      <div class="ws-home-left">

        <div class="ws-home-stats-grid">
          <div class="ws-stat-card ws-stat-accent">
            <span class="ws-stat-num">${state.projects.length}</span>
            <span class="ws-stat-lbl">Total Projects</span>
            <span class="ws-stat-sub">${activeProjects} active</span>
          </div>
          <div class="ws-stat-card">
            <span class="ws-stat-num">${state.workers.length}</span>
            <span class="ws-stat-lbl">Workers</span>
            <span class="ws-stat-sub">global team</span>
          </div>
          <div class="ws-stat-card">
            <span class="ws-stat-num">${activeTickets}</span>
            <span class="ws-stat-lbl">Active Tickets</span>
            <span class="ws-stat-sub">in progress</span>
          </div>
          <div class="ws-stat-card">
            <span class="ws-stat-num" style="color:#34d399">${completeTickets}</span>
            <span class="ws-stat-lbl">Done</span>
            <span class="ws-stat-sub">${completePct}% of total</span>
          </div>
        </div>

        <div class="ws-home-section-label">Navigate</div>
        <div class="ws-home-nav-cards">
          <button class="ws-home-card" data-goto="projects">
            <div class="ws-home-card-left">
              <span class="ws-home-card-icon">${ICON_PROJECTS}</span>
              <div>
                <div class="ws-home-card-label">Projects</div>
                <div class="ws-home-card-sub">${state.projects.length} total · ${activeProjects} active</div>
              </div>
            </div>
            <span class="ws-home-card-arrow">${ICON_ARROW_RIGHT}</span>
          </button>
          <button class="ws-home-card" data-goto="workers">
            <div class="ws-home-card-left">
              <span class="ws-home-card-icon">${ICON_WORKERS}</span>
              <div>
                <div class="ws-home-card-label">Workers</div>
                <div class="ws-home-card-sub">${state.workers.length} team members</div>
              </div>
            </div>
            <span class="ws-home-card-arrow">${ICON_ARROW_RIGHT}</span>
          </button>
          <button class="ws-home-card" data-goto="logs">
            <div class="ws-home-card-left">
              <span class="ws-home-card-icon">${ICON_LOGS}</span>
              <div>
                <div class="ws-home-card-label">Activity Log</div>
                <div class="ws-home-card-sub">${state.globalLogs.length} events</div>
              </div>
            </div>
            <span class="ws-home-card-arrow">${ICON_ARROW_RIGHT}</span>
          </button>
        </div>

      </div>

      <!-- Right column: recent activity -->
      <div class="ws-home-right">
        <div class="ws-home-section-label">Recent Activity</div>
        <div class="ws-home-activity" id="wsHomeActivity">
          ${recentLogs.length === 0
            ? '<p class="ws-home-empty">No activity yet.</p>'
            : recentLogs.map(log => `
                <div class="ws-home-activity-item">
                  <div class="ws-home-activity-dot"></div>
                  <div class="ws-home-activity-content">
                    <div class="ws-home-activity-msg">${log.message.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')}</div>
                    <div class="ws-home-activity-time">${new Date(log.timestamp).toLocaleString()}</div>
                  </div>
                </div>
              `).join('')
          }
        </div>
        ${state.globalLogs.length > 4 ? `
          <button class="ws-home-view-all" data-goto="logs">View all activity ${ICON_ARROW_RIGHT}</button>
        ` : ''}
      </div>

    </div>
  `;

  body.querySelectorAll('[data-goto]').forEach(btn =>
    btn.addEventListener('click', () => { _view = btn.dataset.goto; render(); })
  );
}

// ─── PROJECTS LIST ────────────────────────────────────────────────────────────

function _renderProjectsList(body) {
  const form = document.createElement('div');
  form.className = 'workspace-form-section';
  form.innerHTML = `
    <div class="workspace-form-label">New Project</div>
    <div class="ws-add-project-form">
      <input type="text" id="newProjectTitle" placeholder="Project title..." class="workspace-input" />
      <input type="text" id="newProjectDesc"  placeholder="Short description (optional)..." class="workspace-input" />
      <div class="ws-repo-picker-row">
        <span class="ws-repo-picker-label">Link to a repo folder</span>
        <div class="ws-repo-picker-controls">
          <input type="text" id="addProjRepoPath" class="workspace-input ws-repo-picker-input" placeholder="No folder selected" readonly />
          <button class="workspace-btn-icon" id="addProjBrowseBtn" title="Browse for folder">${ICON_FOLDER_OPEN} Browse</button>
          <button class="workspace-btn-icon workspace-btn-clear" id="addProjClearBtn" title="Clear">&times;</button>
        </div>
      </div>
      <button class="workspace-btn-add" id="addProjectBtn">${ICON_PLUS} Add Project</button>
    </div>
    <div class="workspace-form-error" id="addProjectError"></div>
  `;
  body.appendChild(form);

  // Browse button for repo path
  const browseBtn = form.querySelector('#addProjBrowseBtn');
  const repoPathInput = form.querySelector('#addProjRepoPath');
  const clearBtn = form.querySelector('#addProjClearBtn');
  browseBtn.addEventListener('click', async () => {
    const p = await window.electronAPI.selectFolder();
    if (p) { repoPathInput.value = p; repoPathInput.title = p; }
  });
  clearBtn.addEventListener('click', () => { repoPathInput.value = ''; repoPathInput.title = ''; });

  form.querySelector('#addProjectBtn').addEventListener('click', async () => {
    const errEl = document.getElementById('addProjectError');
    try {
      const repoPath = document.getElementById('addProjRepoPath').value || null;
      createProject(
        document.getElementById('newProjectTitle').value,
        document.getElementById('newProjectDesc').value,
        repoPath,
      );
      if (errEl) { errEl.textContent = ''; errEl.style.display = 'none'; }
      document.getElementById('newProjectTitle').value = '';
      document.getElementById('newProjectDesc').value  = '';
      document.getElementById('addProjRepoPath').value = '';
      render();
    } catch (err) {
      if (errEl) { errEl.textContent = err.message; errEl.style.display = 'block'; }
    }
  });

  const grid = document.createElement('div');
  grid.className = 'workspace-grid';
  const projects = getAllProjects();
  if (projects.length === 0) {
    grid.innerHTML = '<p class="workspace-empty">No projects yet. Create one above.</p>';
  } else {
    projects.forEach(p => grid.appendChild(_buildProjectCard(p)));
  }
  body.appendChild(grid);
}

function _buildProjectCard(project) {
  const tickets   = getTicketsByProject(project.id);
  const done      = tickets.filter(t => t.status === 'complete').length;
  const progress  = tickets.length ? Math.round((done / tickets.length) * 100) : 0;
  const workerCnt = project.assignedWorkerIds.length;

  const card = document.createElement('div');
  card.className = 'workspace-project-card';
  card.innerHTML = `
    <div class="workspace-card-header">
      <div class="workspace-card-title">${_esc(project.title)}</div>
      <div class="workspace-card-spacer"></div>
      <button class="workspace-card-edit" title="Edit">${ICON_EDIT}</button>
      <button class="workspace-card-delete" title="Delete">${ICON_DELETE}</button>
    </div>
    <div class="ws-project-desc">${_esc(project.description) || ''}</div>
    <div class="ws-project-status-badge ws-status-${project.status}">${project.status}</div>
    <div class="ws-project-meta">
      <span>${ICON_WORKERS} ${workerCnt} worker${workerCnt !== 1 ? 's' : ''}</span>
      <span>${ICON_TICKET} ${tickets.length} ticket${tickets.length !== 1 ? 's' : ''}</span>
    </div>
    <div class="ws-progress-bar-wrap"><div class="ws-progress-bar" style="width:${progress}%"></div></div>
    <div class="ws-progress-label">${progress}% complete</div>
  `;

  card.addEventListener('click', e => {
    if (e.target.closest('.workspace-card-edit') || e.target.closest('.workspace-card-delete')) return;
    _selectedProject = getProjectById(project.id);
    _projectTab = 'overview';
    _view = 'project-details';
    render();
  });

  card.querySelector('.workspace-card-edit').addEventListener('click', e => {
    e.stopPropagation();
    _showEditProjectModal(project);
  });

  card.querySelector('.workspace-card-delete').addEventListener('click', async e => {
    e.stopPropagation();
    const ok = await confirmDialog(`Delete project "${project.title}" and all its tickets?`);
    if (!ok) return;
    deleteProject(project.id);
    render();
  });

  return card;
}

function _showEditProjectModal(project) {
  const modal = _createModal('Edit Project', `
    <div class="workspace-form-group">
      <label>Title</label>
      <input type="text" id="editProjTitle" value="${_esc(project.title)}" class="workspace-input" />
    </div>
    <div class="workspace-form-group">
      <label>Description</label>
      <input type="text" id="editProjDesc" value="${_esc(project.description)}" class="workspace-input" />
    </div>
    <div class="workspace-form-group">
      <label>Status</label>
      <select id="editProjStatus" class="workspace-select">
        ${PROJECT_STATUSES.map(s => `<option value="${s}" ${s === project.status ? 'selected' : ''}>${s}</option>`).join('')}
      </select>
    </div>
    <div class="workspace-form-group">
      <label>Linked repo folder</label>
      <div class="ws-repo-picker-controls">
        <input type="text" id="editProjRepoPath" class="workspace-input ws-repo-picker-input" value="${_esc(project.repoPath || '')}" placeholder="No folder selected" readonly />
        <button class="workspace-btn-icon" id="editProjBrowseBtn" title="Browse for folder">${ICON_FOLDER_OPEN} Browse</button>
        <button class="workspace-btn-icon workspace-btn-clear" id="editProjClearBtn" title="Clear">&times;</button>
      </div>
    </div>
  `, errEl => {
    try {
      updateProject(project.id, {
        title:       document.getElementById('editProjTitle').value,
        description: document.getElementById('editProjDesc').value,
        status:      document.getElementById('editProjStatus').value,
        repoPath:    document.getElementById('editProjRepoPath').value || null,
      });
      modal.remove();
      render();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    }
  });
  document.body.appendChild(modal);

  const repoInput = modal.querySelector('#editProjRepoPath');
  modal.querySelector('#editProjBrowseBtn').addEventListener('click', async () => {
    const p = await window.electronAPI.selectFolder();
    if (p) { repoInput.value = p; repoInput.title = p; }
  });
  modal.querySelector('#editProjClearBtn').addEventListener('click', () => {
    repoInput.value = '';
    repoInput.title = '';
  });
}

// ─── WORKERS LIST ─────────────────────────────────────────────────────────────

function _renderWorkersList(body) {
  const form = document.createElement('div');
  form.className = 'workspace-form-section';
  form.innerHTML = `
    <div class="workspace-form-label">Add Worker</div>
    <div class="workspace-add-worker-form">
      <input type="text" id="newWorkerName" placeholder="Worker name..." class="workspace-input" />
      <select id="newWorkerRole" class="workspace-select">
        <option value="">Select role...</option>
        ${WORKER_ROLES.map(r => `<option value="${r}">${r}</option>`).join('')}
      </select>
      <button class="workspace-btn-add" id="addWorkerBtn">${ICON_PLUS} Add Worker</button>
    </div>
    <div class="workspace-form-error" id="addWorkerError"></div>
  `;
  body.appendChild(form);

  form.querySelector('#addWorkerBtn').addEventListener('click', () => {
    const errEl = document.getElementById('addWorkerError');
    try {
      createWorker(
        document.getElementById('newWorkerName').value,
        document.getElementById('newWorkerRole').value,
      );
      if (errEl) { errEl.textContent = ''; errEl.style.display = 'none'; }
      document.getElementById('newWorkerName').value = '';
      document.getElementById('newWorkerRole').value = '';
      render();
    } catch (err) {
      if (errEl) { errEl.textContent = err.message; errEl.style.display = 'block'; }
    }
  });

  const grid = document.createElement('div');
  grid.className = 'workspace-grid';
  const workers = getAllWorkers();
  if (workers.length === 0) {
    grid.innerHTML = '<p class="workspace-empty">No workers yet. Add one above.</p>';
  } else {
    workers.forEach(w => grid.appendChild(_buildWorkerCard(w)));
  }
  body.appendChild(grid);
}

function _buildWorkerCard(worker) {
  const workerTickets    = state.tickets.filter(t => t.assignedWorkerId === worker.id);
  const completedTickets = workerTickets.filter(t => t.status === 'complete').length;
  const projectCount     = state.projects.filter(p => p.assignedWorkerIds.includes(worker.id)).length;

  const card = document.createElement('div');
  card.className = 'workspace-worker-card';
  card.innerHTML = `
    <div class="workspace-card-header">
      <div class="ws-worker-avatar" style="background:${worker.avatarColor}">${worker.name.charAt(0).toUpperCase()}</div>
      <div class="workspace-card-title">${worker.name}</div>
      <div class="workspace-card-spacer"></div>
      <button class="workspace-card-edit" title="Edit">${ICON_EDIT}</button>
      <button class="workspace-card-delete" title="Delete">${ICON_DELETE}</button>
    </div>
    <div class="workspace-card-role">${worker.role}</div>
    <div class="workspace-card-stats">
      <div class="workspace-stat">
        <span class="workspace-stat-value">${projectCount}</span>
        <span class="workspace-stat-label">Projects</span>
      </div>
      <div class="workspace-stat">
        <span class="workspace-stat-value">${workerTickets.length}</span>
        <span class="workspace-stat-label">Tickets</span>
      </div>
      <div class="workspace-stat">
        <span class="workspace-stat-value" style="color:#34d399">${completedTickets}</span>
        <span class="workspace-stat-label">Done</span>
      </div>
    </div>
  `;

  card.querySelector('.workspace-card-edit').addEventListener('click', e => {
    e.stopPropagation();
    _showEditWorkerModal(worker);
  });
  card.querySelector('.workspace-card-delete').addEventListener('click', async e => {
    e.stopPropagation();
    const ok = await confirmDialog(`Delete ${worker.name}? Their tickets will become unassigned.`);
    if (!ok) return;
    deleteWorker(worker.id);
    render();
  });
  return card;
}

function _showEditWorkerModal(worker) {
  const modal = _createModal('Edit Worker', `
    <div class="workspace-form-group">
      <label>Name</label>
      <input type="text" id="editWorkerName" value="${_esc(worker.name)}" class="workspace-input" />
    </div>
    <div class="workspace-form-group">
      <label>Role</label>
      <select id="editWorkerRole" class="workspace-select">
        ${WORKER_ROLES.map(r => `<option value="${r}" ${r === worker.role ? 'selected' : ''}>${r}</option>`).join('')}
      </select>
    </div>
  `, errEl => {
    try {
      updateWorker(
        worker.id,
        document.getElementById('editWorkerName').value,
        document.getElementById('editWorkerRole').value,
      );
      modal.remove();
      render();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    }
  });
  document.body.appendChild(modal);
}

// ─── GLOBAL LOGS ──────────────────────────────────────────────────────────────

function _renderGlobalLogs(body) {
  const logs = state.globalLogs;

  const bar = document.createElement('div');
  bar.className = 'ui-toolbar';
  bar.innerHTML = `
    <span class="ui-toolbar-title">Activity</span>
    <span class="ui-count">${logs.length}</span>
    <span class="ui-spacer"></span>
    <span class="ui-hint">Entries older than ${LOG_RETENTION_DAYS} days are removed automatically</span>
  `;
  body.appendChild(bar);

  if (logs.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'ui-empty';
    empty.textContent = 'No global activity yet.';
    body.appendChild(empty);
    return;
  }

  const list = document.createElement('div');
  list.className = 'workspace-logs-container';
  logs.forEach(log => list.appendChild(_buildLogItem(log)));
  body.appendChild(list);
}

// ─── PROJECT DETAILS ──────────────────────────────────────────────────────────

function _renderProjectDetails(body) {
  if (!_selectedProject) return;
  _selectedProject = getProjectById(_selectedProject.id);
  if (!_selectedProject) { _view = 'projects'; render(); return; }

  const tabs = [
    { key: 'overview', label: 'Overview'  },
    { key: 'workers',  label: `${ICON_WORKERS} Workers`   },
    { key: 'tickets',  label: `${ICON_TICKET} Tickets`   },
    { key: 'db',       label: `${ICON_DATABASE} Database`  },
    { key: 'folders',  label: `${ICON_FOLDER_OPEN} Folders`   },
    { key: 'plannings', label: `${ICON_PLANNING} Plannings` },
    { key: 'stones', label: '💎 Infinity Stones' },
    { key: 'buildkits', label: `${ICON_CHECKLIST} Build Kits` },
    { key: 'logs',      label: `${ICON_LOGS} Logs`     },
    { key: 'repo',      label: `${ICON_REPO} Repo`      },
  ];

  const tabBar = document.createElement('div');
  tabBar.className = 'ws-tab-bar';
  tabs.forEach(t => {
    const btn = document.createElement('button');
    btn.className = `ws-tab-btn ${_projectTab === t.key ? 'active' : ''}`;
    btn.dataset.key = t.key;
    btn.innerHTML = t.label;
    btn.addEventListener('click', () => { _projectTab = t.key; render(); });
    tabBar.appendChild(btn);
  });
  body.appendChild(tabBar);

  const content = document.createElement('div');
  content.className = 'ws-tab-content';
  body.appendChild(content);

  switch (_projectTab) {
    case 'overview': _renderTabOverview(content);     break;
    case 'workers':  _renderTabWorkers(content);      break;
    case 'tickets':  _renderTabTickets(content);      break;
    case 'db':       _renderTabDb(content);            break;
    case 'folders':  _renderTabFolders(content);      break;
    case 'plannings': _renderTabPlannings(content);   break;
    case 'stones':    _renderTabStones(content);      break;
    case 'buildkits': _renderTabBuildKits(content);   break;
    case 'logs':      _renderTabProjectLogs(content); break;
    case 'repo':      _renderTabRepo(content);         break;
  }
}

// ── Tab: Overview ─────────────────────────────────────────────────────────────

function _renderTabOverview(el) {
  const p = _selectedProject;
  el.innerHTML = `
    <div class="ws-overview-grid">
      <div class="ws-overview-field">
        <label>Status</label>
        <select id="overviewStatus" class="workspace-select">
          ${PROJECT_STATUSES.map(s => `<option value="${s}" ${s === p.status ? 'selected':''}>${s}</option>`).join('')}
        </select>
      </div>
      <div class="ws-overview-field ws-overview-full">
        <label>Description</label>
        <input type="text" id="overviewDesc" value="${_esc(p.description)}" class="workspace-input" placeholder="Short description..." />
      </div>
      <div class="ws-overview-field ws-overview-full">
        <label>Overview / Notes</label>
        <textarea id="overviewText" class="workspace-textarea" rows="6" placeholder="Project overview, goals, notes...">${_esc(p.overview)}</textarea>
      </div>
    </div>
    <div class="workspace-form-actions" style="margin-top:12px">
      <button class="workspace-btn-add" id="saveOverviewBtn">Save Overview</button>
    </div>
  `;
  el.querySelector('#saveOverviewBtn').addEventListener('click', () => {
    updateProject(p.id, {
      status:      document.getElementById('overviewStatus').value,
      description: document.getElementById('overviewDesc').value,
      overview:    document.getElementById('overviewText').value,
    });
    render();
  });
  _wireFilePicker(document.getElementById('overviewText'), p.repoPath);
}

// ── Tab: Workers ──────────────────────────────────────────────────────────────

function _renderTabWorkers(el) {
  const p           = _selectedProject;
  const allWorkers  = getAllWorkers();
  const assignedIds = p.assignedWorkerIds;
  const unassigned  = allWorkers.filter(w => !assignedIds.includes(w.id));

  const assignWrap = document.createElement('div');
  assignWrap.className = 'workspace-form-section';
  assignWrap.innerHTML = `
    <div class="workspace-form-label">Assign Worker</div>
    <div class="ws-assign-row">
      <select id="assignWorkerSelect" class="workspace-select" ${unassigned.length === 0 ? 'disabled' : ''}>
        <option value="">${unassigned.length === 0 ? 'All workers assigned' : 'Select worker...'}</option>
        ${unassigned.map(w => `<option value="${w.id}">${w.name} — ${w.role}</option>`).join('')}
      </select>
      <button class="workspace-btn-add" id="assignWorkerBtn" ${unassigned.length === 0 ? 'disabled' : ''}>${ICON_PLUS} Assign</button>
      <div class="workspace-form-error" id="assignWorkerError"></div>
    </div>
  `;
  el.appendChild(assignWrap);

  assignWrap.querySelector('#assignWorkerBtn').addEventListener('click', () => {
    const errEl = document.getElementById('assignWorkerError');
    const id = document.getElementById('assignWorkerSelect').value;
    if (!id) return;
    try {
      assignWorkerToProject(p.id, id);
      if (errEl) { errEl.textContent = ''; errEl.style.display = 'none'; }
      render();
    }
    catch (err) {
      if (errEl) { errEl.textContent = err.message; errEl.style.display = 'block'; }
    }
  });

  const list = document.createElement('div');
  list.className = 'ws-assigned-workers-list';

  if (assignedIds.length === 0) {
    list.innerHTML = '<p class="workspace-empty">No workers assigned yet.</p>';
  } else {
    assignedIds.forEach(wid => {
      const worker = allWorkers.find(w => w.id === wid);
      if (!worker) return;
      const ticketCount = getTicketsByProject(p.id).filter(t => t.assignedWorkerId === wid).length;
      const row = document.createElement('div');
      row.className = 'ws-assigned-worker-row';
      row.innerHTML = `
        <div class="ws-worker-avatar sm" style="background:${worker.avatarColor}">${worker.name.charAt(0).toUpperCase()}</div>
        <div class="ws-assigned-info">
          <span class="ws-assigned-name">${worker.name}</span>
          <span class="ws-assigned-role">${worker.role}</span>
        </div>
        <span class="ws-assigned-tickets">${ticketCount} ticket${ticketCount !== 1 ? 's' : ''}</span>
        <button class="workspace-card-delete ws-remove-worker-btn" data-wid="${wid}" title="Remove">${ICON_REMOVE}</button>
      `;
      row.querySelector('.ws-remove-worker-btn').addEventListener('click', async () => {
        const ok = await confirmDialog(`Remove ${worker.name} from this project?`);
        if (!ok) return;
        removeWorkerFromProject(p.id, wid);
        render();
      });
      list.appendChild(row);
    });
  }
  el.appendChild(list);
}

// ── Tab: Tickets (Kanban) ─────────────────────────────────────────────────────

function _renderTabTickets(el) {
  const p       = _selectedProject;
  const workers = getAllWorkers().filter(w => p.assignedWorkerIds.includes(w.id));
  const tickets = getTicketsByProject(p.id);

  const bar = document.createElement('div');
  bar.className = 'ui-toolbar';
  bar.innerHTML = `
    <span class="ui-toolbar-title">Tickets</span>
    <span class="ui-count">${tickets.length}</span>
    <span class="ui-spacer"></span>
    <button class="ui-btn ui-btn--primary" id="addTicketBtn">${ICON_PLUS} Add</button>
  `;
  el.appendChild(bar);

  bar.querySelector('#addTicketBtn').addEventListener('click', () => {
    openModal({
      title: 'New Ticket',
      submitText: 'Create Ticket',
      bodyHtml: `
        <div class="ui-field">
          <label class="ui-label">Title</label>
          <input type="text" id="ntTitle" class="ui-input" placeholder="Ticket title..." />
        </div>
        <div class="ui-row">
          <div class="ui-field">
            <label class="ui-label">Assignee</label>
            <select id="ntWorker" class="ui-select">
              <option value="">Unassigned</option>
              ${workers.map(w => `<option value="${w.id}">${_esc(w.name)}</option>`).join('')}
            </select>
          </div>
          <div class="ui-field">
            <label class="ui-label">Priority</label>
            <select id="ntPriority" class="ui-select">
              <option value="medium">Medium</option>
              <option value="low">Low</option>
              <option value="high">High</option>
              <option value="critical">Critical</option>
            </select>
          </div>
        </div>
        <div class="ui-field">
          <label class="ui-label">Description</label>
          <textarea id="ntDesc" class="ui-textarea" rows="6" placeholder="Description (optional). Type @ to reference files."></textarea>
        </div>
      `,
      onSubmit: ({ el: m }) => {
        const q = sel => m.querySelector(sel);
        createTicket(
          p.id,
          q('#ntTitle').value,
          q('#ntDesc').value,
          q('#ntWorker').value || null,
          q('#ntPriority').value,
        );
        render();
      },
      onMount: ({ el: m }) => {
        _wireFilePicker(m.querySelector('#ntDesc'), p.repoPath);
      },
    });
  });

  if (tickets.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'ui-empty';
    empty.textContent = 'No tickets yet. Click Add to create one.';
    el.appendChild(empty);
  }

  const board = document.createElement('div');
  board.className = 'ws-kanban-board';

  TICKET_STATUSES.forEach(status => {
    const col = document.createElement('div');
    col.className = 'ws-kanban-col';
    col.dataset.status = status;
    const colTickets = tickets.filter(t => t.status === status);
    col.innerHTML = `
      <div class="ws-kanban-col-header" style="border-top-color:${STATUS_COLORS[status]}">
        <span class="ws-kanban-col-title">${status}</span>
        <span class="ws-kanban-col-count">${colTickets.length}</span>
      </div>
      <div class="ws-kanban-col-body"></div>
    `;
    const colBody = col.querySelector('.ws-kanban-col-body');
    colTickets.forEach(ticket => colBody.appendChild(_buildKanbanCard(ticket, workers, p)));
    board.appendChild(col);
  });

  el.appendChild(board);

  const focusOrder = ['in-progress', 'review', 'pending'];
  const focusStatus = focusOrder.find(s => tickets.some(t => t.status === s));
  if (focusStatus) {
    requestAnimationFrame(() => {
      const target = board.querySelector(`.ws-kanban-col[data-status="${focusStatus}"]`);
      if (!target) return;
      const boardRect = board.getBoundingClientRect();
      const colRect   = target.getBoundingClientRect();
      const offset    = colRect.left - boardRect.left - (board.clientWidth - colRect.width) / 2;
      board.scrollLeft += offset;
    });
  }
}

function _buildKanbanCard(ticket, workers, project) {
  const worker  = workers.find(w => w.id === ticket.assignedWorkerId);
  const PREVIEW = 90; // chars shown before "show more"
  const hasLongDesc = ticket.description && ticket.description.length > PREVIEW;
  const previewText  = hasLongDesc
    ? ticket.description.slice(0, PREVIEW).trimEnd() + '…'
    : ticket.description;

  const card = document.createElement('div');
  card.className = 'ws-kanban-card';
  card.innerHTML = `
    <div class="ws-kanban-card-header">
      <span class="ws-kanban-priority"
        style="background:${PRIORITY_COLORS[ticket.priority]}22;color:${PRIORITY_COLORS[ticket.priority]}">
        ${ticket.priority}
      </span>
      <div class="ws-kanban-card-actions">
        <button class="workspace-ticket-edit"   title="Edit">${ICON_EDIT}</button>
        <button class="workspace-ticket-delete" title="Delete">${ICON_DELETE}</button>
      </div>
    </div>

    <div class="ws-kanban-card-title">${_esc(ticket.title)}</div>

    ${ticket.description ? `
      <div class="ws-kanban-desc-wrap">
        <div class="ws-kanban-card-desc ws-kanban-desc-preview">${_esc(previewText)}</div>
        ${hasLongDesc ? `
          <div class="ws-kanban-card-desc ws-kanban-desc-full" style="display:none">${_esc(ticket.description)}</div>
          <button class="ws-kanban-desc-toggle">Show more</button>
        ` : ''}
      </div>
    ` : ''}

    <div class="ws-kanban-card-footer">
      <div class="ws-kanban-assignee-wrap">
        ${worker
          ? `<span class="ws-kanban-assignee" style="background:${worker.avatarColor}">${worker.name.charAt(0)}</span>
             <span class="ws-kanban-assignee-name">${worker.name}</span>`
          : `<span class="ws-kanban-unassigned">—</span>
             <span class="ws-kanban-assignee-name ws-kanban-unassigned-lbl">Unassigned</span>`}
      </div>
      <select class="ws-kanban-status-select">
        ${TICKET_STATUSES.map(s => `<option value="${s}" ${s === ticket.status ? 'selected':''}>${s}</option>`).join('')}
      </select>
    </div>
  `;

  // Toggle description expand/collapse
  const toggleBtn = card.querySelector('.ws-kanban-desc-toggle');
  if (toggleBtn) {
    const preview = card.querySelector('.ws-kanban-desc-preview');
    const full    = card.querySelector('.ws-kanban-desc-full');
    toggleBtn.addEventListener('click', e => {
      e.stopPropagation();
      const expanded = full.style.display !== 'none';
      full.style.display    = expanded ? 'none'  : 'block';
      preview.style.display = expanded ? 'block' : 'none';
      toggleBtn.textContent = expanded ? 'Show more' : 'Show less';
    });
  }

  card.addEventListener('click', e => {
    const t = e.target;
    if (t.closest('.workspace-ticket-edit')) return;
    if (t.closest('.workspace-ticket-delete')) return;
    if (t.closest('.ws-kanban-status-select')) return;
    if (t.closest('.ws-kanban-desc-toggle')) return;
    e.stopPropagation();
    _showEditTicketModal(ticket, project, workers);
  });

  card.querySelector('.workspace-ticket-edit').addEventListener('click', e => {
    e.stopPropagation();
    _showEditTicketModal(ticket, project, workers);
  });
  card.querySelector('.workspace-ticket-delete').addEventListener('click', async e => {
    e.stopPropagation();
    const ok = await confirmDialog('Delete this ticket?');
    if (!ok) return;
    deleteTicket(ticket.id);
    render();
  });
  card.querySelector('.ws-kanban-status-select').addEventListener('change', e => {
    updateTicketStatus(ticket.id, e.target.value);
    render();
  });

  return card;
}

function _showEditTicketModal(ticket, project, workers) {
  const modal = _createModal('Edit Ticket', `
  <div class="ws-edit-ticket-grid">

    <div class="ws-edit-ticket-left">
      <div class="workspace-form-group">
        <label>Title</label>
        <input type="text" id="etTitle" value="${_esc(ticket.title)}" class="workspace-input" />
      </div>
      <div class="workspace-form-group">
        <label>Assigned Worker</label>
        <select id="etWorker" class="workspace-select">
          <option value="">Unassigned</option>
          ${workers.map(w => `<option value="${w.id}" ${w.id === ticket.assignedWorkerId ? 'selected':''}>${w.name}</option>`).join('')}
        </select>
      </div>
      <div class="workspace-form-group">
        <label>Priority</label>
        <select id="etPriority" class="workspace-select">
          ${TICKET_PRIORITIES.map(p => `<option value="${p}" ${p === ticket.priority ? 'selected':''}>${p}</option>`).join('')}
        </select>
      </div>
      <div class="workspace-form-group">
        <label>Status</label>
        <select id="etStatus" class="workspace-select">
          ${TICKET_STATUSES.map(s => `<option value="${s}" ${s === ticket.status ? 'selected':''}>${s}</option>`).join('')}
        </select>
      </div>
    </div>

    <div class="ws-edit-ticket-right">
      <label>Description</label>
      <textarea id="etDesc" class="workspace-textarea">${_esc(ticket.description)}</textarea>
    </div>

  </div>
  `, errEl => {
    try {
      updateTicket(ticket.id, {
        title:            document.getElementById('etTitle').value,
        description:      document.getElementById('etDesc').value,
        assignedWorkerId: document.getElementById('etWorker').value || null,
        priority:         document.getElementById('etPriority').value,
        status:           document.getElementById('etStatus').value,
      });
      modal.remove();
      render();
    } catch (err) {
      errEl.textContent = err.message;
      errEl.style.display = 'block';
    }
  });
  document.body.appendChild(modal);
  _wireFilePicker(document.getElementById('etDesc'), project.repoPath);
}

// ── Tab: Database ─────────────────────────────────────────────────────────────

function _renderTabDb(el) {
  const p = _selectedProject;
  el.innerHTML = `
    <div class="ws-fullheight-section">
      <div class="workspace-form-label">Database Info</div>
      <textarea id="dbInfoText" class="ws-fullheight-textarea"
        placeholder="Describe your database schema, tables, relations, indexes...">${_esc(p.databaseInfo)}</textarea>
      <div class="ws-fullheight-footer">
        <button class="workspace-btn-add" id="saveDbBtn">Save</button>
      </div>
    </div>
  `;
  el.querySelector('#saveDbBtn').addEventListener('click', () => {
    updateProject(p.id, { databaseInfo: document.getElementById('dbInfoText').value });
    render();
  });
  _wireFilePicker(document.getElementById('dbInfoText'), p.repoPath);
}

// ── Tab: Folder Structure (3 panels) ─────────────────────────────────────────

function _renderTabFolders(el) {
  const p = _selectedProject;

  // Migrate legacy single folderStructure field into folderMain if folderMain is empty
  const mainVal     = p.folderMain     || p.folderStructure || '';
  const frontendVal = p.folderFrontend || '';
  const backendVal  = p.folderBackend  || '';

  el.className = 'ws-tab-content ws-folders-tab';

  el.innerHTML = `
    <div class="ws-folders-grid">

      <div class="ws-folder-panel" data-panel="main">
        <div class="ws-folder-panel-header">
          <span class="ws-folder-panel-icon">${ICON_CODEBASE}</span>
          <div>
            <div class="ws-folder-panel-title">Full Codebase</div>
            <div class="ws-folder-panel-sub">Root / monorepo structure</div>
          </div>
        </div>
        <textarea id="folderMain" class="ws-fullheight-textarea"
          placeholder="root/\n├─ src/\n│   ├─ frontend/\n│   └─ backend/\n├─ docs/\n└─ package.json">${_esc(mainVal)}</textarea>
      </div>

      <div class="ws-folder-panel" data-panel="frontend">
        <div class="ws-folder-panel-header">
          <span class="ws-folder-panel-icon">${ICON_DESIGN}</span>
          <div>
            <div class="ws-folder-panel-title">Frontend</div>
            <div class="ws-folder-panel-sub">UI / client-side structure</div>
          </div>
        </div>
        <textarea id="folderFrontend" class="ws-fullheight-textarea"
          placeholder="src/\n├─ components/\n├─ pages/\n├─ hooks/\n├─ styles/\n└─ utils/">${_esc(frontendVal)}</textarea>
      </div>

      <div class="ws-folder-panel" data-panel="backend">
        <div class="ws-folder-panel-header">
          <span class="ws-folder-panel-icon">${ICON_GEAR}</span>
          <div>
            <div class="ws-folder-panel-title">Backend</div>
            <div class="ws-folder-panel-sub">Server / API structure</div>
          </div>
        </div>
        <textarea id="folderBackend" class="ws-fullheight-textarea"
          placeholder="src/\n├─ controllers/\n├─ services/\n├─ models/\n├─ routes/\n└─ middleware/">${_esc(backendVal)}</textarea>
      </div>

    </div>

    <div class="workspace-form-actions ws-folders-save-row">
      <button class="workspace-btn-add" id="saveFoldersBtn">Save All</button>
    </div>
  `;

  el.querySelector('#saveFoldersBtn').addEventListener('click', () => {
    updateProject(p.id, {
      folderMain:     document.getElementById('folderMain').value,
      folderFrontend: document.getElementById('folderFrontend').value,
      folderBackend:  document.getElementById('folderBackend').value,
    });
    render();
  });
  _wireFilePicker(document.getElementById('folderMain'), p.repoPath);
  _wireFilePicker(document.getElementById('folderFrontend'), p.repoPath);
  _wireFilePicker(document.getElementById('folderBackend'), p.repoPath);
}

// ── Tab: Plannings ──────────────────────────────────────────────────────────────

function _renderTabPlannings(el) {
  const p = _selectedProject;
  const notes = Array.isArray(p.planningNotes) ? p.planningNotes : [];

  // Reset selection if the selected note no longer exists
  if (!notes.find(n => n.id === _selectedNoteId)) {
    _selectedNoteId = notes.length > 0 ? notes[0].id : null;
  }

  const container = document.createElement('div');
  container.style.cssText = 'display:flex;gap:16px;flex:1;min-height:0;';

  const sidebar = document.createElement('div');
  sidebar.style.cssText = 'width:220px;flex-shrink:0;display:flex;flex-direction:column;gap:6px;background:var(--bg-elevated,#111d34);border:1px solid var(--border-default,rgba(255,255,255,0.09));border-radius:14px;padding:14px;overflow-y:auto;';

  const sidebarTitle = document.createElement('div');
  sidebarTitle.style.cssText = 'font-weight:600;font-size:0.85rem;color:var(--text-secondary,#a0b0d8);padding-bottom:8px;margin-bottom:2px;border-bottom:1px solid var(--border-subtle,rgba(255,255,255,0.07));flex-shrink:0;';
  sidebarTitle.textContent = 'Plans';
  sidebar.appendChild(sidebarTitle);

  notes.forEach((note, i) => {
    const item = document.createElement('div');
    const displayName = note.title || note.content?.split('\n')[0]?.trim() || `Note ${i + 1}`;
    item.textContent = displayName;
    const selected = note.id === _selectedNoteId;
    item.style.cssText = `padding:8px 10px;border-radius:8px;cursor:pointer;font-size:0.83rem;word-break:break-word;transition:all 0.12s;${selected ? 'background:var(--accent);color:var(--accent-text,#000);font-weight:600;' : 'color:var(--text-primary,#eef2ff);background:transparent;'}`;
    if (!selected) {
      item.addEventListener('mouseenter', () => { item.style.background = 'rgba(255,255,255,0.06)'; });
      item.addEventListener('mouseleave', () => { item.style.background = 'transparent'; });
    }
    item.addEventListener('click', () => { _selectedNoteId = note.id; render(); });
    sidebar.appendChild(item);
  });

  const addBtn = document.createElement('button');
  addBtn.innerHTML = `${ICON_PLUS} Add`;
  addBtn.className = 'workspace-btn-add';
  addBtn.style.cssText = 'margin-top:auto;width:100%;flex-shrink:0;';
  addBtn.addEventListener('click', () => {
    if (!Array.isArray(p.planningNotes)) p.planningNotes = [];
    const newNote = { id: genId(), title: '', content: '' };
    p.planningNotes.push(newNote);
    _selectedNoteId = newNote.id;
    updateProject(p.id, { planningNotes: p.planningNotes });
    render();
  });
  sidebar.appendChild(addBtn);
  container.appendChild(sidebar);

  // ── Right panel ──
  const right = document.createElement('div');
  right.style.cssText = 'flex:1;display:flex;flex-direction:column;background:var(--bg-elevated,#111d34);border:1px solid var(--border-default,rgba(255,255,255,0.09));border-radius:14px;padding:22px 24px;gap:14px;min-height:0;';

  const selectedNote = _selectedNoteId ? notes.find(n => n.id === _selectedNoteId) : notes[0] || null;

  if (selectedNote) {
    if (!_selectedNoteId) _selectedNoteId = selectedNote.id;

    const rightHeader = document.createElement('div');
    rightHeader.style.cssText = 'display:flex;justify-content:space-between;align-items:center;flex-shrink:0;';

    const titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'workspace-input';
    titleInput.value = selectedNote.title || '';
    titleInput.placeholder = 'Note title...';
    titleInput.style.cssText = 'font-size:1rem;font-weight:600;padding:10px 14px;flex:1;';
    titleInput.addEventListener('input', () => {
      selectedNote.title = titleInput.value;
      markDirty();
    });
    rightHeader.appendChild(titleInput);

    const delBtn = document.createElement('button');
    delBtn.innerHTML = ICON_REMOVE;
    delBtn.style.cssText = 'background:transparent;border:1px solid var(--red-dim,rgba(255,80,80,0.3));color:var(--red,#ff5050);border-radius:8px;padding:6px 14px;cursor:pointer;font-size:0.85rem;margin-left:10px;flex-shrink:0;';
    delBtn.addEventListener('mouseenter', () => { delBtn.style.background = 'rgba(255,80,80,0.1)'; });
    delBtn.addEventListener('mouseleave', () => { delBtn.style.background = 'transparent'; });
    delBtn.addEventListener('click', () => {
      p.planningNotes = notes.filter(n => n.id !== selectedNote.id);
      _selectedNoteId = null;
      updateProject(p.id, { planningNotes: p.planningNotes });
      render();
    });
    rightHeader.appendChild(delBtn);
    right.appendChild(rightHeader);

    const textarea = document.createElement('textarea');
    textarea.className = 'ws-fullheight-textarea';
    textarea.value = selectedNote.content || '';
    textarea.placeholder = 'Write your planning notes...';
    textarea.addEventListener('input', () => {
      selectedNote.content = textarea.value;
      markDirty();
    });
    right.appendChild(textarea);
    _wireFilePicker(textarea, p.repoPath);
  } else {
    const empty = document.createElement('div');
    empty.style.cssText = 'flex:1;display:flex;align-items:center;justify-content:center;color:var(--text-secondary,#a0b0d8);font-size:0.9rem;';
    empty.textContent = 'No plans yet. Click "+ Add" to create one.';
    right.appendChild(empty);
  }

  container.appendChild(right);
  el.appendChild(container);
}

const STONES = [
  { key: 'stoneCodeStandards',  label: 'Code Standards',      color: 'var(--accent)', placeholder: 'ESLint rules, naming conventions, formatting standards, code review checklist...' },
  { key: 'stoneProjectOverview', label: 'Project Overview',   color: '#f87171', placeholder: 'What this project does, goals, non-goals, target users, key decisions...' },
  { key: 'stoneProgressTracker', label: 'Progress Tracker',   color: '#34d399', placeholder: 'Current milestone, what is done, what is next, blockers...' },
  { key: 'stoneUIContext',       label: 'UI Context',         color: '#fbbf24', placeholder: 'Design system, component library, color tokens, layout rules, UX patterns...' },
  { key: 'stoneArchitecture',    label: 'Architecture Context', color: '#c0c0c0', placeholder: 'System design, services, data flow, tech stack, infra decisions...' },
  { key: 'stoneAIWorkflow',      label: 'AI Workflow Rules',  color: '#a78bfa', placeholder: 'How to prompt AI for this project, rules it must follow, context to always include...' },
];

function _renderTabStones(el) {
  const p = _selectedProject;

  // Grid of 6 stone cards
  const grid = document.createElement('div');
  grid.className = 'ws-stones-grid';

  STONES.forEach(stone => {
    const value = p[stone.key] || '';
    const empty = !value.trim();

    const card = document.createElement('div');
    card.className = 'ws-stone-card';
    card.style.setProperty('--stone-color', stone.color);
    card.innerHTML = `
      <div class="ws-stone-gem">
        <svg viewBox="0 0 40 40" width="32" height="32">
          <polygon points="20,4 36,14 36,26 20,36 4,26 4,14" 
            fill="${stone.color}22" stroke="${stone.color}" stroke-width="1.5"/>
          <polygon points="20,4 36,14 20,18" fill="${stone.color}44"/>
          <polygon points="20,18 36,14 36,26 20,36" fill="${stone.color}33"/>
        </svg>
      </div>
      <div class="ws-stone-label">${stone.label}</div>
      <div class="ws-stone-preview ${empty ? 'ws-stone-empty' : ''}">${empty ? 'Click to add context…' : _esc(value.trim())}</div>
    `;

    card.addEventListener('click', () => _openStoneModal(p, stone));
    grid.appendChild(card);
  });

  el.appendChild(grid);
}

function _openStoneModal(project, stone) {
  const existing = project[stone.key] || '';

  const overlay = document.createElement('div');
  overlay.className = 'workspace-modal-overlay ws-stone-modal-overlay';
  overlay.innerHTML = `
    <div class="workspace-modal ws-stone-modal">
      <div class="workspace-modal-header" style="border-bottom-color:${stone.color}44">
        <div class="ws-stone-modal-title">
          <span class="ws-stone-modal-dot" style="background:${stone.color}"></span>
          <h2>${stone.label}</h2>
        </div>
        <button class="workspace-modal-close">${ICON_REMOVE}</button>
      </div>
      <div class="ws-stone-modal-body">
        <textarea class="ws-stone-textarea" id="wsStoneTextarea"
          placeholder="${stone.placeholder}"
          spellcheck="true"
        >${_esc(existing)}</textarea>
      </div>
      <div class="workspace-modal-footer">
        <span class="ws-stone-char-count" id="wsStoneCharCount">${existing.length} chars</span>
        <button class="workspace-btn-cancel ws-stone-cancel-btn">Cancel</button>
        <button class="workspace-btn-add ws-stone-save-btn" style="background:${stone.color};color:#000">Save</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const textarea = overlay.querySelector('#wsStoneTextarea');
  const charCount = overlay.querySelector('#wsStoneCharCount');

  textarea.addEventListener('input', () => {
    charCount.textContent = textarea.value.length + ' chars';
  });

  const close = () => overlay.remove();

  overlay.querySelector('.workspace-modal-close').addEventListener('click', close);
  overlay.querySelector('.ws-stone-cancel-btn').addEventListener('click', close);
  overlay.addEventListener('click', e => { if (e.target === overlay) close(); });

  overlay.querySelector('.ws-stone-save-btn').addEventListener('click', () => {
    updateProject(project.id, { [stone.key]: textarea.value });
    _selectedProject = getProjectById(project.id);
    close();
    // Re-render the stones tab to show updated preview
    const content = document.querySelector('.ws-tab-content');
    if (content) { content.innerHTML = ''; _renderTabStones(content); }
  });

  // Focus textarea
  requestAnimationFrame(() => textarea.focus());
  _wireFilePicker(textarea, project.repoPath);
}

// ── Tab: Build Kits ───────────────────────────────────────────────────────

const KIT_PALETTE = ['#f87171', 'var(--accent)', '#34d399', '#fbbf24', '#c0c0c0', '#a78bfa'];

function _renderTabBuildKits(el) {
  const p = _selectedProject;
  ensureDefaultKits(p);
  if (!Array.isArray(p.buildKits)) p.buildKits = [];

  el.replaceChildren();

  // ── Toolbar ──
  const toolbar = document.createElement('div');
  toolbar.className = 'ws-bk-toolbar';
  let allDone = 0; let allTotal = 0;
  for (const kit of p.buildKits) {
    const { done, total } = getKitProgress(kit);
    allDone += done; allTotal += total;
  }
  const pct = allTotal > 0 ? Math.round((allDone / allTotal) * 100) : 0;
  toolbar.innerHTML = `
    <div class="ws-bk-toolbar-left">
      <button class="workspace-btn-add" id="bkAddKitBtn">${ICON_PLUS} Add Kit</button>
    </div>
    <div class="ws-bk-toolbar-summary">
      <div class="ws-bk-toolbar-progress"><div class="ws-bk-toolbar-progress-bar" style="width:${pct}%"></div></div>
      <span class="ws-bk-summary-pct">${pct}%</span>
      <span class="ws-bk-summary-frac">${allDone}/${allTotal}</span>
    </div>
  `;
  el.appendChild(toolbar);

  toolbar.querySelector('#bkAddKitBtn').addEventListener('click', () => {
    const name = prompt('Kit name:');
    if (!name?.trim()) return;
    const desc = prompt('Description (optional):') || '';
    addKit(p, { name: name.trim(), description: desc, items: [] });
    updateProject(p.id, { buildKits: p.buildKits });
    _renderTabBuildKits(el);
  });

  // ── Flow rows ──
  const flow = document.createElement('div');
  flow.className = 'ws-bk-flow';

  for (let i = 0; i < p.buildKits.length; i++) {
    const kit = p.buildKits[i];
    if (!kit.color) kit.color = KIT_PALETTE[i % KIT_PALETTE.length];
    flow.appendChild(_buildFlowRow(p, kit, el));
  }

  el.appendChild(flow);
}

function _buildFlowRow(project, kit, parentEl) {
  const { done, total } = getKitProgress(kit);
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  const row = document.createElement('div');
  row.className = 'ws-bk-flow-row';
  row.style.setProperty('--bk-color', kit.color);

  // ── Left: parent box ──
  const left = document.createElement('div');
  left.className = 'ws-bk-flow-parent';
  const catBadge = kit.category === 'frontend'
    ? '<span class="ws-bk-cat-badge ws-bk-cat-fe">FRONTEND</span>'
    : kit.category === 'backend'
      ? '<span class="ws-bk-cat-badge ws-bk-cat-be">BACKEND</span>'
      : '';
  left.innerHTML = `
    <div class="ws-bk-flow-parent-header">
      <div class="ws-bk-flow-parent-title">${_esc(kit.name)}</div>
      <button class="ws-bk-flow-remove" title="Remove kit">${ICON_REMOVE}</button>
    </div>
    ${catBadge ? '<div class="ws-bk-cat-row">' + catBadge + '</div>' : ''}
    <div class="ws-bk-flow-parent-desc">${_esc(kit.description)}</div>
    <div class="ws-bk-flow-parent-progress">
      <div class="ws-bk-progress-wrap"><div class="ws-bk-progress-bar" style="width:${pct}%"></div></div>
      <span class="ws-bk-progress-label">${done}/${total}</span>
    </div>
  `;
  row.appendChild(left);

  left.querySelector('.ws-bk-flow-remove').addEventListener('click', async () => {
    const ok = await confirmDialog(`Remove kit "${kit.name}" and all its items?`);
    if (!ok) return;
    removeKit(project, kit.id);
    updateProject(project.id, { buildKits: project.buildKits });
    _renderTabBuildKits(parentEl);
  });

  // ── Connector line ──
  const connector = document.createElement('div');
  connector.className = 'ws-bk-flow-connector';
  row.appendChild(connector);

  // ── Right: items grid ──
  const right = document.createElement('div');
  right.className = 'ws-bk-flow-items';

  if (kit.items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ws-bk-flow-empty';
    empty.textContent = 'No items';
    right.appendChild(empty);
  } else {
    for (const item of kit.items) {
      right.appendChild(_buildFlowItemCard(project, kit, item, parentEl));
    }
  }

  row.appendChild(right);
  return row;
}

function _buildFlowItemCard(project, kit, item, parentEl) {
  const checked = isItemChecked(item);
  const hasChildren = item.children && item.children.length > 0;
  const allChecked = hasChildren && item.children.every(c => isItemChecked(c));
  const partial = hasChildren && !allChecked && item.children.some(c => isItemChecked(c));

  const card = document.createElement('div');
  card.className = 'ws-bk-flow-card' + (checked ? ' ws-bk-flow-card--done' : '');

  // ── Top row: checkbox + name + remove ──
  const topRow = document.createElement('div');
  topRow.className = 'ws-bk-flow-card-top';

  const checkLabel = document.createElement('label');
  checkLabel.className = 'ws-bk-check' + (checked ? ' ws-bk-check--on' : '') + (partial ? ' ws-bk-check--partial' : '');
  checkLabel.innerHTML = `
    <input type="checkbox" ${checked ? 'checked' : ''} data-item-id="${item.id}" ${hasChildren ? 'disabled' : ''} />
    <span class="ws-bk-check-visual">${checked ? ICON_CHECK : partial ? ICON_DASH : ''}</span>
  `;
  checkLabel.querySelector('input').addEventListener('change', () => {
    toggleItem(project, kit.id, item.id);
    updateProject(project.id, { buildKits: project.buildKits });
    _renderTabBuildKits(parentEl);
  });
  topRow.appendChild(checkLabel);

  const nameEl = document.createElement('span');
  nameEl.className = 'ws-bk-flow-card-name';
  nameEl.textContent = item.name;
  nameEl.addEventListener('click', () => _openBkDetailModal(project, kit, item.id, parentEl));
  topRow.appendChild(nameEl);

  const stageMeta = item.stage && getStageMeta(item.stage);
  if (stageMeta) {
    const stageBadge = document.createElement('span');
    stageBadge.className = 'ws-bk-stage-badge';
    stageBadge.textContent = stageMeta.label;
    stageBadge.style.setProperty('--stage-color', stageMeta.color);
    stageBadge.title = stageMeta.desc;
    topRow.appendChild(stageBadge);
  }

  if (!hasChildren) {
    const delBtn = document.createElement('button');
    delBtn.className = 'ws-bk-flow-card-remove';
    delBtn.innerHTML = ICON_DELETE;
    delBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeItem(project, kit.id, item.id);
      updateProject(project.id, { buildKits: project.buildKits });
      _renderTabBuildKits(parentEl);
    });
    topRow.appendChild(delBtn);
  }

  card.appendChild(topRow);

  // ── Desc ──
  const desc = document.createElement('div');
  desc.className = 'ws-bk-flow-card-desc';
  desc.textContent = item.description || '';
  card.appendChild(desc);

  // ── Children pills with checkboxes ──
  if (hasChildren && item.children.length > 0) {
    const pills = document.createElement('div');
    pills.className = 'ws-bk-flow-card-pills';
    for (const child of item.children) {
      const pill = document.createElement('div');
      pill.className = 'ws-bk-flow-pill' + (child.checked ? ' ws-bk-flow-pill--done' : '');
      pill.innerHTML = `
        <label class="ws-bk-pill-check">
          <input type="checkbox" ${child.checked ? 'checked' : ''} data-item-id="${child.id}" data-kit-id="${kit.id}" class="ws-bk-pill-input" />
          <span>${child.checked ? ICON_CHECK : ''}</span>
        </label>
        <span class="ws-bk-pill-name">${_esc(child.name)}</span>
        <button class="ws-bk-pill-detail" title="View details">⋮</button>
      `;
      pill.querySelector('input').addEventListener('change', () => {
        toggleItem(project, kit.id, child.id);
        updateProject(project.id, { buildKits: project.buildKits });
        _renderTabBuildKits(parentEl);
      });
      pill.querySelector('.ws-bk-pill-name').addEventListener('click', (e) => {
        e.stopPropagation();
        _openBkDetailModal(project, kit, child.id, parentEl);
      });
      pill.querySelector('.ws-bk-pill-detail').addEventListener('click', (e) => {
        e.stopPropagation();
        _openBkDetailModal(project, kit, child.id, parentEl);
      });
      pills.appendChild(pill);
    }

    const addPill = document.createElement('button');
    addPill.className = 'ws-bk-flow-add-pill';
    addPill.textContent = '+';
    addPill.title = 'Add child item';
    addPill.addEventListener('click', () => {
      const name = prompt('Child item name:');
      if (!name?.trim()) return;
      const desc2 = prompt('Description (optional):') || '';
      const details = prompt('Implementation details (optional):') || '';
      addItemToKit(project, kit.id, item.id, { name: name.trim(), description: desc2, details, checked: false });
      updateProject(project.id, { buildKits: project.buildKits });
      _renderTabBuildKits(parentEl);
    });
    pills.appendChild(addPill);

    card.appendChild(pills);
  }

  return card;
}

function _openBkDetailModal(project, kit, itemId, parentEl) {
  const item = _findBkItem(kit, itemId);
  if (!item) return;

  const promptText = getItemPrompt(item);

  const overlay = document.createElement('div');
  overlay.className = 'workspace-modal-overlay';
  overlay.innerHTML = `
    <div class="workspace-modal ws-bk-modal">
      <div class="workspace-modal-header">
        <h2>${_esc(item.name)}</h2>
        <button class="workspace-modal-close">${ICON_REMOVE}</button>
      </div>
      <div class="workspace-modal-form">
        <div class="workspace-form-group">
          <label>Description</label>
          <p class="ws-bk-modal-desc">${_esc(item.description || 'No description')}</p>
          <label style="margin-top:16px">Implementation Details</label>
          <textarea id="bkDetailText" class="workspace-textarea ws-bk-modal-textarea" rows="8" placeholder="Where to place this, implementation guidance, code examples...">${_esc(item.details || '')}</textarea>
        </div>
        <div class="ws-bk-modal-prompt-column">
          <label>AI Prompt <span class="ws-prompt-badge">copy-ready</span></label>
          <div class="ws-bk-modal-prompt-box">
            <pre class="ws-bk-modal-prompt-text">${_esc(promptText)}</pre>
            <button class="workspace-btn-add ws-copy-prompt-btn">Copy Prompt</button>
          </div>
        </div>
      </div>
      <div class="workspace-modal-footer">
        <button class="workspace-btn-cancel ws-modal-cancel-btn">Cancel</button>
        <button class="workspace-btn-add ws-modal-save-btn">Save Details</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  _wireFilePicker(overlay.querySelector('#bkDetailText'), project.repoPath);

  overlay.querySelector('.workspace-modal-close').addEventListener('click', () => overlay.remove());
  overlay.querySelector('.ws-modal-cancel-btn').addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });

  overlay.querySelector('.ws-modal-save-btn').addEventListener('click', () => {
    const details = overlay.querySelector('#bkDetailText').value;
    updateItemDetails(project, kit.id, itemId, details);
    updateProject(project.id, { buildKits: project.buildKits });
    overlay.remove();
  });

  const copyBtn = overlay.querySelector('.ws-copy-prompt-btn');
  copyBtn.addEventListener('click', function() {
    navigator.clipboard.writeText(promptText).then(function() {
      var orig = copyBtn.textContent;
      copyBtn.textContent = 'Copied!';
      copyBtn.style.background = 'var(--green, #22c55e)';
      setTimeout(function() {
        copyBtn.textContent = orig;
        copyBtn.style.background = '';
      }, 2000);
    }).catch(function() {
      copyBtn.textContent = 'Copy failed';
      setTimeout(function() { copyBtn.textContent = 'Copy Prompt'; }, 2000);
    });
  });
}

function _findBkItem(kit, itemId) {
  for (const item of kit.items || []) {
    if (item.id === itemId) return item;
    if (item.children) {
      const found = item.children.find(c => c.id === itemId);
      if (found) return found;
    }
  }
  return null;
}

// ── Tab: Project Logs ─────────────────────────────────────────────────────────

function _renderTabProjectLogs(el) {
  const logs = (_selectedProject.projectLogs || []);

  const bar = document.createElement('div');
  bar.className = 'ui-toolbar';
  bar.innerHTML = `
    <span class="ui-toolbar-title">Project Logs</span>
    <span class="ui-count">${logs.length}</span>
    <span class="ui-spacer"></span>
    <span class="ui-hint">Entries older than ${LOG_RETENTION_DAYS} days are removed automatically</span>
  `;
  el.appendChild(bar);

  if (logs.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'ui-empty';
    empty.textContent = 'No project activity yet.';
    el.appendChild(empty);
    return;
  }

  const list = document.createElement('div');
  list.className = 'workspace-logs-container';
  logs.forEach(log => list.appendChild(_buildLogItem(log)));
  el.appendChild(list);
}

// ── Tab: Repo ─────────────────────────────────────────────────────────────────

function _renderTabRepo(el) {
  const p = _selectedProject;
  const linked = p.repoPath;
  el.innerHTML = `
    <div class="ws-repo-tab-card">
      <div class="ws-repo-tab-header">
        <label>Linked Folder</label>
        <span class="ws-repo-tab-status ${linked ? '' : 'ws-repo-tab-unlinked'}">
          ${linked ? 'Linked' : 'Not linked'}
        </span>
      </div>
      ${linked ? `<div class="ws-repo-tab-path" title="${_esc(linked)}">${_esc(linked)}</div>` : ''}
      <div class="ws-repo-tab-actions">
        <button class="workspace-btn-add" id="repoTabBrowseBtn" style="display:inline-flex;align-items:center;gap:6px">${ICON_FOLDER_OPEN} ${linked ? 'Change Folder' : 'Select Folder'}</button>
        ${linked ? `<button class="workspace-btn-cancel" id="repoTabClearBtn" style="display:inline-flex;align-items:center;gap:6px">${ICON_REMOVE} Unlink</button>` : ''}
      </div>
    </div>
  `;
  el.querySelector('#repoTabBrowseBtn')?.addEventListener('click', async () => {
    const rp = await window.electronAPI.selectFolder();
    if (rp) {
      updateProject(p.id, { repoPath: rp });
      _selectedProject = getProjectById(p.id);
      _renderTabRepo(el);
    }
  });
  el.querySelector('#repoTabClearBtn')?.addEventListener('click', () => {
    updateProject(p.id, { repoPath: null });
    _selectedProject = getProjectById(p.id);
    _renderTabRepo(el);
  });
}

// ─── Shared helpers ───────────────────────────────────────────────────────────

function _buildLogItem(log) {
  const el = document.createElement('div');
  el.className = 'workspace-log-item';
  const date = new Date(log.timestamp);
  el.innerHTML = `
    <div class="workspace-log-content">
      <div class="workspace-log-message">${_renderMarkdown(log.message)}</div>
      <div class="workspace-log-time">${date.toLocaleString()}</div>
    </div>
  `;
  return el;
}

function _renderMarkdown(str) {
  return String(str).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

function _esc(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function _createModal(title, bodyHtml, onSave) {
  const m = buildModal({
    title,
    bodyHtml,
    submitText: 'Save',
    onSubmit: ({ errEl }) => {
      errEl.textContent = '';
      errEl.style.display = 'none';
      onSave(errEl);
      return false;
    },
  });
  return m.el;
}