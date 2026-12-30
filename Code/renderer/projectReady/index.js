import { state } from '../app_manager/appState.js';
import { closeAllPanels } from '../app_manager/toolsManager.js';
import { openModal } from '../utils/uiModal.js';

const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="22" height="22"><circle cx="12" cy="12" r="9"/><path d="M10 8l6 4-6 4z"/></svg>';

let button = null;
let modal = null;
let data = null;
let pending = 0;
const unchecked = new Set();

function esc(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

function paintButton() {
  const apps = data ? data.apps : [];
  const loading = pending > 0 || !!(data && data.running);
  const green = !loading && apps.length > 0 && apps.every((a) => a.ready);
  const partial = !loading && !green && apps.some((a) => a.ready);
  button.classList.toggle('pr-loading', loading);
  button.classList.toggle('pr-green', green);
  button.classList.toggle('pr-busy', partial);
  if (loading) button.title = data && data.running ? 'Making the project ready...' : 'Checking the project...';
  else button.title = green ? 'Project is ready to run' : 'Project is not ready yet';
}

function row(app) {
  let status = app.ready ? 'ready' : 'not ready';
  if (app.missing.length) status = 'missing: ' + app.missing.join(', ');
  if (app.blocked.length) status = 'install first: ' + app.blocked.join(', ');
  if (data.current === app.rel) status = 'working...';
  const checked = !app.blocked.length && !unchecked.has(app.rel);
  const mark = app.ready
    ? '<i>\u2713</i>'
    : '<input type="checkbox" data-rel="' + esc(app.rel) + '"' + (checked ? ' checked' : '') + (data.running || app.blocked.length ? ' disabled' : '') + '>';
  return '<label class="pr-row' + (app.ready ? ' ready' : '') + '">' +
    mark +
    '<b>' + esc(app.rel) + '</b><span>' + esc(app.framework) + '</span><em>' + esc(status) + '</em>' +
    (app.error ? '<small>' + esc(app.error) + '</small>' : '') +
    '</label>';
}

function actionHtml() {
  if (data.running) return '<button type="button" class="ui-btn ui-btn--ghost" data-pr="cancel">Cancel job</button>';
  if (!data.apps.some((a) => !a.ready && !a.blocked.length)) return '';
  return '<button type="button" class="ui-btn ui-btn--primary" data-pr="run">Make Ready</button>';
}

function paintModal() {
  if (!modal) return;
  if (!data) {
    modal.body.innerHTML = '<p>' + (pending > 0 ? 'Checking...' : 'Could not check the project.') + '</p>';
    return;
  }
  const rows = data.apps.length ? data.apps.map(row).join('') : '<p>No Node or PHP app found.</p>';
  modal.body.innerHTML = '<div class="pr-list">' + rows + '</div>' +
    '<pre class="pr-log">' + esc(data.log.join('\n')) + '</pre>' +
    actionHtml();
  const log = modal.body.querySelector('.pr-log');
  log.scrollTop = log.scrollHeight;
}

async function refresh() {
  const repo = state.selectedRepoPath;
  let next = null;
  pending += 1;
  paintButton();
  try {
    if (repo) next = await window.projectReadyAPI.scan(repo);
  } catch (err) {
    console.error('[ProjectReady] scan failed:', err);
  }
  pending -= 1;
  if (repo === state.selectedRepoPath) data = next;
  paintButton();
  paintModal();
}

function onBodyClick(e) {
  const action = e.target.dataset.pr;
  if (action === 'cancel') window.projectReadyAPI.cancel(state.selectedRepoPath);
  if (action !== 'run') return;
  const rels = Array.from(modal.body.querySelectorAll('input:checked'), (i) => i.dataset.rel);
  if (rels.length) window.projectReadyAPI.run(state.selectedRepoPath, rels);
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
  refresh();
}

function onEvent(payload) {
  if (payload.repo !== state.selectedRepoPath) return;
  if (payload.refresh) {
    refresh();
    return;
  }
  if (!data) return;
  data.log = data.log.concat(payload.line).slice(-200);
  const log = modal && modal.body.querySelector('.pr-log');
  if (!log) return;
  log.textContent = data.log.join('\n');
  log.scrollTop = log.scrollHeight;
}

function mount() {
  const group = document.querySelector('#ideActivityBar .ide-ab-top');
  if (!group) {
    setTimeout(mount, 500);
    return;
  }
  group.appendChild(button);
  refresh();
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
    data = null;
    refresh();
  });
  mount();
}