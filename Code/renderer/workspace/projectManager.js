/**
 * projectManager.js
 * ──────────────────
 * Project CRUD + project-scoped log helpers.
 *
 * Folder structure is split into 3 independent fields:
 *   folderMain      — full codebase / monorepo root
 *   folderFrontend  — frontend-specific structure
 *   folderBackend   — backend-specific structure
 */

import { state, markDirty, genId } from './workspaceStore.js';
import { ensureDefaultKits } from './buildKitManager.js';

// ─── Constants ────────────────────────────────────────────────────────────────

export const PROJECT_STATUSES = ['planning', 'pending', 'in-progress', 'maintenance', 'complete'];
export const BOARD_STATUSES = ['focus', 'next', 'backlog', 'hold', 'done'];

export const BOARD_LABELS = {
  focus:   'Focus Now',
  next:    'Up Next',
  backlog: 'Backlog',
  hold:    'On Hold',
  done:    'Done',
};

export const BOARD_COLORS = {
  focus:   '#f87171',
  next:    '#fbbf24',
  backlog: '#556080',
  hold:    '#a78bfa',
  done:    '#34d399',
};


// ─── Queries ──────────────────────────────────────────────────────────────────

export function getAllProjects() {
  return state.projects;
}

export function getProjectById(id) {
  return state.projects.find(p => p.id === id) || null;
}

export function getProjectByRepoPath(repoPath) {
  if (!repoPath) return null;
  const np = repoPath.replace(/\\/g, '/').toLowerCase();
  return state.projects.find(p => p.repoPath && p.repoPath.replace(/\\/g, '/').toLowerCase() === np) || null;
}

// ─── Create ───────────────────────────────────────────────────────────────────

export function createProject(title, description = '', repoPath = null) {
  if (!title?.trim()) throw new Error('Project title is required');

  const project = {
    id: genId(),
    title: title.trim(),
    description: description.trim(),
    repoPath: repoPath || null,
    overview: '',
    // 3-part folder structure
    folderMain: '',
    folderFrontend: '',
    folderBackend: '',
    // Legacy field kept for backward-compat with any saved data
    folderStructure: '',
    databaseInfo: '',
    planningNotes: [],
    buildKits: [],
    status: 'planning',
    assignedWorkerIds: [],
    projectLogs: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  state.projects.push(project);
  ensureDefaultKits(project);
  _addGlobalLog('project_created', `Project **${project.title}** created`);
  markDirty();
  return project;
}

// ─── Update ───────────────────────────────────────────────────────────────────

export function updateProject(id, fields) {
  const project = getProjectById(id);
  if (!project) throw new Error('Project not found');

const allowed = [
  'title', 'description', 'overview',
  'folderMain', 'folderFrontend', 'folderBackend',
  'folderStructure', // legacy
  'databaseInfo', 'planningNotes', 'status', 'repoPath', 'buildKits',
  // Infinity Stones
  'stoneCodeStandards', 'stoneProjectOverview', 'stoneProgressTracker',
  'stoneUIContext', 'stoneArchitecture', 'stoneAIWorkflow',
];
  allowed.forEach(key => {
    if (fields[key] !== undefined) project[key] = fields[key];
  });
  project.updatedAt = new Date().toISOString();

  if (fields.status) {
    _addProjectLog(project, 'status_changed', `Status changed to **${fields.status}**`);
    if (fields.status === 'complete') {
      _addGlobalLog('project_completed', `Project **${project.title}** marked complete`);
    }
  }

  markDirty();
}

// ─── Delete ───────────────────────────────────────────────────────────────────

export function deleteProject(id) {
  const project = getProjectById(id);
  if (!project) throw new Error('Project not found');

  const title = project.title;
  state.projects = state.projects.filter(p => p.id !== id);
  state.tickets = state.tickets.filter(t => t.projectId !== id);
  _addGlobalLog('project_deleted', `Project **${title}** deleted`);
  markDirty();
}

// ─── Worker Assignment ────────────────────────────────────────────────────────

export function assignWorkerToProject(projectId, workerId) {
  const project = getProjectById(projectId);
  if (!project) throw new Error('Project not found');
  if (project.assignedWorkerIds.includes(workerId)) return;

  const worker = state.workers.find(w => w.id === workerId);
  if (!worker) throw new Error('Worker not found');

  project.assignedWorkerIds.push(workerId);
  project.updatedAt = new Date().toISOString();

  _addProjectLog(project, 'worker_assigned', `**${worker.name}** assigned to project`);
  _addGlobalLog('worker_assigned', `**${worker.name}** assigned to project **${project.title}**`);
  markDirty();
}

export function removeWorkerFromProject(projectId, workerId) {
  const project = getProjectById(projectId);
  if (!project) throw new Error('Project not found');

  const worker = state.workers.find(w => w.id === workerId);
  project.assignedWorkerIds = project.assignedWorkerIds.filter(id => id !== workerId);
  project.updatedAt = new Date().toISOString();

  state.tickets
    .filter(t => t.projectId === projectId && t.assignedWorkerId === workerId)
    .forEach(t => { t.assignedWorkerId = null; });

  if (worker) {
    _addProjectLog(project, 'worker_removed', `**${worker.name}** removed from project`);
  }
  markDirty();
}

// ─── Project-scoped log helpers ───────────────────────────────────────────────

export function addProjectLog(projectId, type, message) {
  const project = getProjectById(projectId);
  if (!project) return;
  _addProjectLog(project, type, message);
  markDirty();
}

function _addProjectLog(project, type, message) {
  if (!Array.isArray(project.projectLogs)) project.projectLogs = [];
  project.projectLogs.unshift({
    id: genId(),
    type,
    message,
    timestamp: new Date().toISOString(),
  });
}

// ─── Global log ───────────────────────────────────────────────────────────────

function _addGlobalLog(type, message) {
  state.globalLogs.unshift({
    id: genId(),
    type,
    message,
    timestamp: new Date().toISOString(),
  });
}

export function addGlobalLog(type, message) {
  _addGlobalLog(type, message);
  markDirty();
}
function _boardKey(project) {
  return BOARD_STATUSES.includes(project.boardStatus) ? project.boardStatus : 'backlog';
}

function _sortedBoardColumn(status) {
  const rank = (p) => (Number.isFinite(p.boardOrder) ? p.boardOrder : 1e9);
  return state.projects
    .filter(p => _boardKey(p) === status)
    .sort((a, b) => {
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    });
}

function _renumberBoardColumn(status) {
  _sortedBoardColumn(status).forEach((p, i) => { p.boardOrder = i; });
}

export function getBoardProjects(status) {
  return _sortedBoardColumn(status);
}

export function setProjectBoardStatus(id, status) {
  if (!BOARD_STATUSES.includes(status)) throw new Error('Invalid board status');
  const project = getProjectById(id);
  if (!project) throw new Error('Project not found');

  const previous = _boardKey(project);
  if (previous === status) return;

  project.boardStatus = status;
  project.boardOrder = 1e9;
  project.updatedAt = new Date().toISOString();
  _renumberBoardColumn(previous);
  _renumberBoardColumn(status);

  const label = BOARD_LABELS[status];
  _addProjectLog(project, 'board_changed', `Moved to **${label}** on the project board`);
  _addGlobalLog('board_changed', `Project **${project.title}** moved to **${label}**`);
  markDirty();
}

export function moveProjectOnBoard(id, direction) {
  const project = getProjectById(id);
  if (!project) throw new Error('Project not found');

  const status = _boardKey(project);
  _renumberBoardColumn(status);
  const column = _sortedBoardColumn(status);
  const idx = column.findIndex(p => p.id === id);
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (idx === -1 || swapIdx < 0 || swapIdx >= column.length) return;

  const other = column[swapIdx];
  const tmp = project.boardOrder;
  project.boardOrder = other.boardOrder;
  other.boardOrder = tmp;
  markDirty();
}

export function setProjectBoardNote(id, note) {
  const project = getProjectById(id);
  if (!project) return;
  project.boardNote = String(note || '');
  project.updatedAt = new Date().toISOString();
  markDirty();
}
