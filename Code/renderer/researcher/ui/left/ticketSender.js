import { onTicketEvent } from '../../../automationTool/badge.js';
import { stepIndexOf } from '../../../automationTool/flow.js';
import { api, node, button, createImageInput } from './ticketShared.js';
import { openTicketModal, renderTicketModal } from './ticketModal.js';
import { createTicketView } from './ticketView.js';

const REPO_KEY = 'rs_ticket_repo';
const SYNC_MS = 3000;

const mine = new Set();
const images = [];
let repos = [];
let tickets = [];
let els = null;
let view = null;
let timer = null;
let sending = false;
let targetRun = 0;
let syncRun = 0;

function note(text, error = false) {
  els.note.textContent = text;
  els.note.dataset.error = String(error);
}

async function loadRepos() {
  const result = await api().getRepos();
  repos = (result && result.repos) || [];
  let saved = '';
  try {
    saved = localStorage.getItem(REPO_KEY) || '';
  } catch (_) {}
  const chosen = els.repo.value || saved;
  els.repo.replaceChildren(...repos.map((repo) => {
    const option = node('option', '', repo.name + (repo.active ? ' (current)' : ''));
    option.value = repo.path;
    return option;
  }));
  const fallback = repos.find((repo) => repo.active) || repos[0];
  els.repo.value = repos.some((repo) => repo.path === chosen) ? chosen : (fallback ? fallback.path : '');
}

async function currentTab() {
  const snapshot = await window.electronAPI.researcher.tabs({ action: 'list' });
  const instances = await window.electronAPI.researcher.instances();
  const tab = instances.find((item) => item.id === snapshot.activeId) || null;
  let problem = '';
  let status = 'Ready';
  if (!tab) {
    problem = 'Open a tab first.';
    status = 'No tab';
  } else if (!tab.supported) {
    problem = 'Tickets work on Claude tabs only.';
    status = 'Unavailable';
  } else if (tab.busy) {
    problem = 'This tab is busy with another reply or ticket.';
    status = 'Busy';
  }
  return { tab, problem, status };
}

async function refreshTarget() {
  const run = ++targetRun;
  try {
    const { tab, problem, status } = await currentTab();
    if (run !== targetRun) return;
    const name = tab ? tab.accountName : 'No tab open';
    const title = tab ? tab.title.replace(/\s*-\s*Claude$/, '') : '';
    els.avatar.textContent = tab ? name.charAt(0).toUpperCase() : '?';
    els.targetName.textContent = name;
    els.targetTitle.textContent = title;
    els.targetStatus.textContent = status;
    els.targetProblem.textContent = problem;
    els.target.title = title ? name + '\n' + title : name;
    els.target.dataset.ready = String(!problem);
    els.send.disabled = sending || !!problem;
  } catch (err) {
    console.warn('[RS] could not read the current tab:', err);
  }
}

function listed() {
  return tickets.filter((ticket) => (ticket.state !== 'done' && stepIndexOf(ticket.state) >= 0)
    || (mine.has(ticket.id) && ticket.state === 'failed'));
}

async function sync() {
  refreshTarget();
  const run = ++syncRun;
  try {
    const result = await api().list({});
    if (!result || !result.ok || run !== syncRun) return;
    tickets = (result.tickets || []).filter((ticket) => !ticket.passive);
    const shown = listed();
    const review = shown.filter((ticket) => ticket.state === 'awaiting_human_review').length;
    els.open.textContent = 'Tickets (' + shown.length + ')' + (review ? ' \u00b7 ' + review + ' to review' : '');
    renderTicketModal(shown);
    const selectedId = view.selectedId();
    if (!selectedId) return;
    const selected = tickets.find((ticket) => ticket.id === selectedId);
    if (selected) view.update(selected);
    else view.close();
  } catch (err) {
    console.warn('[RS] ticket progress failed:', err);
  }
}

function scheduleSync() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    sync();
  }, 250);
}

function selectTicket(ticket) {
  els.compose.classList.add('rs-hidden');
  view.open(ticket);
  if (ticket.tabId) {
    window.electronAPI.researcher.tabs({ action: 'activate', id: ticket.tabId });
  }
}

async function sendTicket() {
  const textarea = document.getElementById('rsTextarea');
  const prompt = textarea.value.trim();
  const repo = repos.find((item) => item.path === els.repo.value);
  if (!prompt || !repo) {
    note('Type a task and choose a repository.', true);
    return;
  }
  sending = true;
  els.send.disabled = true;
  note('Sending ticket...');
  try {
    const { tab, problem } = await currentTab();
    if (problem) throw new Error(problem);
    const result = await api().create({
      repoPath: repo.path,
      repoName: repo.name,
      prompt,
      accountId: tab.accountId,
      tabId: tab.id,
      serviceId: 'claude',
      images,
    });
    if (result && result.ticket) mine.add(result.ticket.id);
    if (!result || !result.ok) throw new Error((result && result.error) || 'Ticket could not be started');
    textarea.value = '';
    images.length = 0;
    els.imageInput.refresh();
    note('Ticket sent to ' + tab.accountName + '.');
  } catch (err) {
    note(err.message, true);
  } finally {
    sending = false;
    sync();
  }
}

export function initTicketSender() {
  const textarea = document.getElementById('rsTextarea');
  if (els || !textarea || !window.electronAPI.automationTickets) return;

  els = {
    open: button('Tickets (0)', () => openTicketModal(listed(), selectTicket), 'secondary'),
    compose: node('div', 'rs-compose'),
    target: node('div', 'rs-target'),
    avatar: node('span', 'rs-target-avatar', '?'),
    targetName: node('span', 'rs-target-name'),
    targetTitle: node('span', 'rs-target-title'),
    targetStatus: node('span', 'rs-target-status'),
    targetProblem: node('span', 'rs-target-problem'),
    repo: node('select', 'rs-tickets-repo'),
    send: button('Send ticket', sendTicket, 'primary'),
    imageInput: createImageInput(textarea, () => images),
    note: node('div', 'rs-tickets-note'),
  };
  view = createTicketView(() => {
    els.compose.classList.remove('rs-hidden');
    refreshTarget();
  }, scheduleSync);

  const info = node('div', 'rs-target-info');
  info.append(els.targetName, els.targetTitle);
  els.target.append(els.avatar, info, els.targetStatus, els.targetProblem);
  const row = node('div', 'rs-tickets-row');
  row.append(els.repo, els.send);
  textarea.before(els.open, els.compose, view.root);
  els.compose.append(els.target, textarea, els.imageInput.root, row, els.note);

  els.repo.addEventListener('focus', () => {
    loadRepos().catch((err) => note(err.message, true));
  });
  els.repo.addEventListener('change', () => {
    try {
      localStorage.setItem(REPO_KEY, els.repo.value);
    } catch (_) {}
  });

  document.addEventListener('researcher:tabs', scheduleSync);
  onTicketEvent(scheduleSync);
  setInterval(() => {
    if (document.body.classList.contains('rs-open')) sync();
  }, SYNC_MS);
  loadRepos().catch((err) => note(err.message, true));
  sync();
}