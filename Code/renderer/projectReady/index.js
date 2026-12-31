import { state } from '../app_manager/appState.js';
import { closeAllPanels } from '../app_manager/toolsManager.js';
import { openModal } from '../utils/uiModal.js';

const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><circle cx="12" cy="12" r="9"/><path d="M10 8l6 4-6 4z"/></svg>';
const SPIN = '<span class="pr-spin"></span>';

let button = null;
let modal = null;
let viewRepo = '';
let jobList = [];
let opening = false;
let starting = '';
let armed = false;
let logFrame = 0;
const scans = new Map();
const scanning = new Map();
const stale = new Set();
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
  const loading = opening || running || scanning.has(state.selectedRepoPath);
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
  return Array.from(repos, (repo) => {
    const busy = jobList.some((j) => j.repo === repo && j.running);
    return '<button type="button" class="pr-tab' + (repo === viewRepo ? ' active' : '') + '" data-repo="' + esc(repo) + '" title="' + esc(repo) + '">' +
      (busy ? SPIN : '') + esc(repoName(repo)) + '</button>';
  }).join('');
}

function row(data, app) {
  let status = app.ready ? 'ready' : 'not ready';
  if (app.damaged.length) status = 'damaged';
  if (app.missing.length) status = 'missing: ' + app.missing.join(', ');
  if (app.blocked.length) status = 'install first: ' + app.blocked.join(', ');
  const working = data.current === app.rel;
  const checked = !app.blocked.length && !unchecked.has(app.rel);
  const failed = app.result && app.result.ok === false;
  return '<label class="pr-row' + (app.ready ? ' ready' : '') + '">' +
    '<input type="checkbox" data-rel="' + esc(app.rel) + '" data-ready="' + (app.ready ? '1' : '0') + '"' + (checked ? ' checked' : '') + (data.running || app.blocked.length ? ' disabled' : '') + '>' +
    '<b>' + esc(app.rel) + '</b><span>' + esc(app.framework) + '</span>' +
    '<em>' + (working ? SPIN + 'working' : esc(status)) + '</em>' +
    app.damaged.map((d) => '<small class="bad">' + esc(d) + '</small>').join('') +
    (app.result ? '<small class="' + (failed ? 'bad' : '') + '">' + esc(app.result.text) + '</small>' : '') +
    '</label>';
}

function actionButton(action, label, primary) {
  const busy = starting === action || (action === 'check' && scanning.has(viewRepo));
  return '<button type="button" class="ui-btn ui-btn--' + (primary ? 'primary' : 'ghost') + '" data-pr="' + action + '"' + (starting || busy ? ' disabled' : '') + '>' +
    (busy ? SPIN : '') + label + '</button>';
}

function actionsHtml(data) {
  if (data.running) return actionButton('cancel', 'Cancel job', false);
  const usable = data.apps.filter((a) => !a.blocked.length);
  let html = actionButton('check', 'Check Again', false);
  if (usable.length) html += actionButton('clean', armed ? 'Click again to delete and reinstall' : 'Clean Reinstall', false);
  if (usable.some((a) => a.ready)) html += actionButton('test', 'Test Run', true);
  if (usable.some((a) => !a.ready)) html += actionButton('fix', 'Make Ready', true);
  return html;
}

function paintLog() {
  if (logFrame) return;
  logFrame = requestAnimationFrame(() => {
    logFrame = 0;
    if (!modal) return;
    const log = modal.body.querySelector('.pr-log');
    const data = scans.get(viewRepo);
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    log.textContent = data ? data.checks.concat(data.log.length ? [''].concat(data.log) : []).join('\n') : 'Checking...';
    if (atEnd) log.scrollTop = log.scrollHeight;
  });
}

function paintModal() {
  if (!modal) return;
  const data = scans.get(viewRepo);
  const list = modal.body.querySelector('.pr-list');
  const actions = modal.body.querySelector('.pr-actions');
  modal.body.querySelector('.pr-tabs').innerHTML = tabsHtml();
  if (!data) {
    list.innerHTML = '<p>' + (scanning.has(viewRepo) ? SPIN + 'Checking the project...' : 'Could not check the project.') + '</p>';
    actions.innerHTML = scanning.has(viewRepo) ? '' : actionButton('check', 'Check Again', false);
  } else {
    list.innerHTML = data.apps.length ? data.apps.map((a) => row(data, a)).join('') : '<p>No Node or PHP app found.</p>';
    actions.innerHTML = actionsHtml(data);
  }
  paintLog();
}

function refresh(repo) {
  if (!repo) {
    paintButton();
    return Promise.resolve();
  }
  if (scanning.has(repo)) {
    stale.add(repo);
    return scanning.get(repo);
  }
  const task = window.projectReadyAPI.scan(repo)
    .then((next) => {
      scans.set(repo, next);
      jobList = next.jobs;
    })
    .catch((err) => console.error('[ProjectReady] scan failed:', err))
    .finally(() => {
      scanning.delete(repo);
      if (stale.delete(repo)) refresh(repo);
      paintButton();
      paintModal();
    });
  scanning.set(repo, task);
  paintButton();
  paintModal();
  return task;
}

async function start(action) {
  if (starting) return;
  const clean = action === 'clean';
  const filter = clean ? '' : '[data-ready="' + (action === 'test' ? '1' : '0') + '"]';
  const rels = Array.from(modal.body.querySelectorAll('input' + filter + ':checked'), (i) => i.dataset.rel);
  if (!rels.length) return;
  const repo = viewRepo;
  starting = action;
  paintModal();
  try {
    await window.projectReadyAPI.run(repo, { rels, clean });
    if (scanning.has(repo)) await scanning.get(repo);
    await refresh(repo);
  } finally {
    starting = '';
    paintModal();
  }
}

function onBodyClick(e) {
  const target = e.target.closest('button');
  if (!target) return;
  if (target.dataset.repo) {
    viewRepo = target.dataset.repo;
    unchecked.clear();
    armed = false;
    paintModal();
    refresh(viewRepo);
    return;
  }
  const action = target.dataset.pr;
  if (action === 'clean' && !armed) {
    armed = true;
    paintModal();
    return;
  }
  armed = false;
  if (action === 'cancel') {
    target.disabled = true;
    target.innerHTML = SPIN + 'Cancelling...';
    window.projectReadyAPI.cancel(viewRepo);
  }
  if (action === 'check') refresh(viewRepo);
  if (action === 'test' || action === 'fix' || action === 'clean') start(action);
}

function onBodyChange(e) {
  const rel = e.target.dataset.rel;
  if (!rel) return;
  if (e.target.checked) unchecked.delete(rel);
  else unchecked.add(rel);
}

function show() {
  opening = false;
  if (!state.selectedRepoPath) {
    paintButton();
    return;
  }
  closeAllPanels();
  viewRepo = state.selectedRepoPath;
  armed = false;
  modal = openModal({
    title: 'Project Readiness',
    bodyHtml:
      '<div class="pr-split">' +
        '<div class="pr-left"><div class="pr-tabs"></div><div class="pr-list"></div><div class="pr-actions"></div></div>' +
        '<pre class="pr-log"></pre>' +
      '</div>',
    hideFooter: true,
    onClose: () => {
      modal = null;
    },
  });
  modal.el.classList.add('pr-overlay');
  modal.body.addEventListener('click', onBodyClick);
  modal.body.addEventListener('change', onBodyChange);
  refresh(viewRepo);
}

function open() {
  if (modal) {
    modal.close();
    return;
  }
  if (opening) return;
  opening = true;
  paintButton();
  requestAnimationFrame(() => setTimeout(show, 0));
}

function onEvent(payload) {
  if (payload.refresh) {
    refresh(payload.repo);
    return;
  }
  const data = scans.get(payload.repo);
  if (!data) return;
  data.log = data.log.concat(payload.line).slice(-500);
  if (modal && payload.repo === viewRepo) paintLog();
}

let checkTimer = 0;

function scheduleCheck() {
  clearTimeout(checkTimer);
  const delay = Math.max(3000, 12000 - performance.now());
  checkTimer = setTimeout(() => {
    requestIdleCallback(() => refresh(state.selectedRepoPath), { timeout: 5000 });
  }, delay);
}
function mount() {
  const group = document.querySelector('#ideActivityBar .ide-ab-top');
  if (!group) {
    setTimeout(mount, 500);
    return;
  }
  group.appendChild(button);
  paintButton();
  scheduleCheck();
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
    paintButton();
    scheduleCheck();
  });
  mount();
}