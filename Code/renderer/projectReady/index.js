import { state } from '../app_manager/appState.js';
import { closeAllPanels } from '../app_manager/toolsManager.js';
import { openModal } from '../utils/uiModal.js';

const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><circle cx="12" cy="12" r="9"/><path d="M10 8l6 4-6 4z"/></svg>';

let button = null;
let modal = null;
let viewRepo = '';
let jobList = [];
let pending = 0;
const scans = new Map();
const latest = new Map();
const unchecked = new Set();

function esc(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

function repoName(repo) {
  return String(repo).split(/[\\/]/).filter(Boolean).pop() || repo;
}

function paintButton() {
  const data = scans.get(state.selectedRepoPath);
  const apps = data ? data.apps : [];
  const running = jobList.some((j) => j.running);
  const loading = pending > 0 || running;
  const green = !loading && apps.length > 0 && apps.every((a) => a.ready);
  const partial = !loading && !green && apps.some((a) => a.ready);
  button.classList.toggle('pr-loading', loading);
  button.classList.toggle('pr-green', green);
  button.classList.toggle('pr-busy', partial);
  if (running) button.title = 'A readiness job is running...';
  else if (loading) button.title = 'Checking the project...';
  else button.title = green ? 'Project is ready to run' : 'Project is not ready yet';
}

function tabsHtml() {
  const repos = new Set([state.selectedRepoPath, ...jobList.map((j) => j.repo)].filter(Boolean));
  if (repos.size < 2) return '';
  return '<div class="pr-tabs">' + Array.from(repos, (repo) => {
    const busy = jobList.some((j) => j.repo === repo && j.running);
    return '<button type="button" class="pr-tab' + (repo === viewRepo ? ' active' : '') + '" data-repo="' + esc(repo) + '" title="' + esc(repo) + '">' +
      esc(repoName(repo)) + (busy ? ' (running)' : '') + '</button>';
  }).join('') + '</div>';
}

function row(data, app) {
  let status = app.ready ? 'ready' : 'not ready';
  if (app.missing.length) status = 'missing: ' + app.missing.join(', ');
  if (app.blocked.length) status = 'install first: ' + app.blocked.join(', ');
  if (data.current === app.rel) status = 'working...';
  const checked = !app.blocked.length && !unchecked.has(app.rel);
  const failed = app.result && app.result.ok === false;
  return '<label class="pr-row' + (app.ready ? ' ready' : '') + '">' +
    '<input type="checkbox" data-rel="' + esc(app.rel) + '" data-ready="' + (app.ready ? '1' : '0') + '"' + (checked ? ' checked' : '') + (data.running || app.blocked.length ? ' disabled' : '') + '>' +
    '<b>' + esc(app.rel) + '</b><span>' + esc(app.framework) + '</span><em>' + esc(status) + '</em>' +
    (app.result ? '<small class="' + (failed ? 'bad' : '') + '">' + esc(app.result.text) + '</small>' : '') +
    '</label>';
}

function actionsHtml(data) {
  if (data.running) return '<button type="button" class="ui-btn ui-btn--ghost" data-pr="cancel">Cancel job</button>';
  const usable = data.apps.filter((a) => !a.blocked.length);
  let html = '<button type="button" class="ui-btn ui-btn--ghost" data-pr="check">Check Again</button>';
  if (usable.some((a) => a.ready)) html += '<button type="button" class="ui-btn ui-btn--primary" data-pr="test">Test Run</button>';
  if (usable.some((a) => !a.ready)) html += '<button type="button" class="ui-btn ui-btn--primary" data-pr="fix">Make Ready</button>';
  return html;
}

function logText(data) {
  return data.checks.concat(data.log.length ? [''].concat(data.log) : []).join('\n');
}

function paintLog(data) {
  const log = modal.body.querySelector('.pr-log');
  if (!log) return;
  log.textContent = logText(data);
  log.scrollTop = log.scrollHeight;
}

function paintModal() {
  if (!modal) return;
  const data = scans.get(viewRepo);
  if (!data) {
    modal.body.innerHTML = tabsHtml() + '<p>' + (pending > 0 ? 'Checking...' : 'Could not check the project.') + '</p>';
    return;
  }
  const rows = data.apps.length ? data.apps.map((a) => row(data, a)).join('') : '<p>No Node or PHP app found.</p>';
  modal.body.innerHTML = tabsHtml() +
    '<div class="pr-list">' + rows + '</div>' +
    '<pre class="pr-log"></pre>' +
    '<div class="pr-actions">' + actionsHtml(data) + '</div>';
  paintLog(data);
}

async function refresh(repo) {
  if (!repo) {
    paintButton();
    return;
  }
  const ticket = (latest.get(repo) || 0) + 1;
  latest.set(repo, ticket);
  pending += 1;
  paintButton();
  try {
    const next = await window.projectReadyAPI.scan(repo);
    if (latest.get(repo) === ticket) {
      scans.set(repo, next);
      jobList = next.jobs;
    }
  } catch (err) {
    console.error('[ProjectReady] scan failed:', err);
  }
  pending -= 1;
  paintButton();
  paintModal();
}

function start(wantReady) {
  const boxes = modal.body.querySelectorAll('input[data-ready="' + (wantReady ? '1' : '0') + '"]:checked');
  const rels = Array.from(boxes, (i) => i.dataset.rel);
  if (rels.length) window.projectReadyAPI.run(viewRepo, rels);
}

function onBodyClick(e) {
  const target = e.target.closest('button');
  if (!target) return;
  if (target.dataset.repo) {
    viewRepo = target.dataset.repo;
    unchecked.clear();
    paintModal();
    refresh(viewRepo);
    return;
  }
  const action = target.dataset.pr;
  if (action === 'cancel') window.projectReadyAPI.cancel(viewRepo);
  if (action === 'check') refresh(viewRepo);
  if (action === 'test') start(true);
  if (action === 'fix') start(false);
}

function onBodyChange(e) {
  const rel = e.target.dataset.rel;
  if (!rel) return;
  if (e.target.checked) unchecked.delete(rel);
  else unchecked.add(rel);
}

function open() {
  if (modal) {
    modal.close();
    return;
  }
  if (!state.selectedRepoPath) return;
  closeAllPanels();
  viewRepo = state.selectedRepoPath;
  modal = openModal({
    title: 'Project Readiness',
    bodyHtml: '<p>Checking...</p>',
    hideFooter: true,
    onClose: () => {
      modal = null;
    },
  });
  modal.body.addEventListener('click', onBodyClick);
  modal.body.addEventListener('change', onBodyChange);
  paintModal();
  refresh(viewRepo);
}

function onEvent(payload) {
  if (payload.refresh) {
    refresh(payload.repo);
    return;
  }
  const data = scans.get(payload.repo);
  if (!data) return;
  data.log = data.log.concat(payload.line).slice(-500);
  if (modal && payload.repo === viewRepo) paintLog(data);
}

function mount() {
  const group = document.querySelector('#ideActivityBar .ide-ab-top');
  if (!group) {
    setTimeout(mount, 500);
    return;
  }
  group.appendChild(button);
  refresh(state.selectedRepoPath);
}

export function init() {
  if (button || !window.projectReadyAPI) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = './styles/project-ready.css';
  document.head.appendChild(link);
  button = document.createElement('button');
  button.id = 'ideReadyBtn';
  button.type = 'button';
  button.className = 'tool-btn ide-ab-btn';
  button.innerHTML = ICON;
  button.addEventListener('click', open);
  window.projectReadyAPI.onEvent(onEvent);
  document.addEventListener('repoConsole:close-request', () => {
    if (modal) modal.close();
  });
  document.addEventListener('repo:switched', () => {
    if (modal) modal.close();
    unchecked.clear();
    refresh(state.selectedRepoPath);
  });
  mount();
}