import { state } from './state.js';
import { automationTemplate } from './template.js';
import { state as appState } from '../app_manager/appState.js';

let root = null;
let focusedTicketId = '';
let selectedTicketId = '';
let removeDialogResolver = null;
let removeDialogKeyHandler = null;

function node(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function api() {
  return window.electronAPI.automationTickets;
}

function notice(text, error = false) {
  const el = root && root.querySelector('.automation-tool-notice');
  if (!el) return;
  el.textContent = text || '';
  el.dataset.error = String(error);
}

function renderSelects() {
  const repo = root.querySelector('[name="repo"]');
  const account = root.querySelector('[name="account"]');
  const previousRepo = repo.value;
  const previousAccount = account.value;
  repo.replaceChildren();
  for (const item of state.repos) {
    const option = node('option', '', item.name + (item.active ? ' (current)' : ''));
    option.value = item.path;
    repo.appendChild(option);
  }
  const filterRepo = root.querySelector('[name="filterRepo"]');
  const selectedFilterRepo = filterRepo.value;
  filterRepo.replaceChildren(node('option', '', 'All repositories'));
  filterRepo.firstElementChild.value = '';
  for (const item of state.repos) {
    const option = node('option', '', item.name);
    option.value = item.path;
    filterRepo.appendChild(option);
  }
  filterRepo.value = selectedFilterRepo;
  if (state.repos.some((item) => item.path === previousRepo)) {
    repo.value = previousRepo;
  } else if (appState.selectedRepoPath && state.repos.some((item) => item.path === appState.selectedRepoPath)) {
    repo.value = appState.selectedRepoPath;
  } else {
    const active = state.repos.find((item) => item.active);
    if (active) repo.value = active.path;
  }

  account.replaceChildren();
  for (const item of state.accounts) {
    const option = node('option', '', item.serviceName + ' · ' + item.tabId + ' · ' + item.state);
    option.value = item.tabId;
    option.disabled = !['active', 'asleep'].includes(item.state);
    account.appendChild(option);
  }
  const previouslySelected = state.accounts.find((item) => item.tabId === previousAccount
    && ['active', 'asleep'].includes(item.state));
  const available = previouslySelected || state.accounts.find((item) => ['active', 'asleep'].includes(item.state));
  if (available) account.value = available.tabId;
}

function renderTickets() {
  const list = root.querySelector('.automation-tool-ticket-groups');
  list.replaceChildren();
  const detail = root.querySelector('[data-ticket-detail]');
  const ticketsPanel = root.querySelector('.automation-tool-tickets');
  const toggleButton = root.querySelector('[data-action="toggle-tickets"]');
  ticketsPanel.hidden = !state.showTickets;
  toggleButton.setAttribute('aria-expanded', String(state.showTickets));
  toggleButton.textContent = state.showTickets
    ? 'Hide tickets'
    : 'View tickets' + (state.tickets.length ? ' (' + state.tickets.length + ')' : '');
  const heading = root.closest('.automation-tool-panel')?.querySelector('.automation-tool-panel-title');
  if (heading) heading.textContent = state.reviewCount ? 'Automation · ' + state.reviewCount + ' review needed' : 'Automation';

  if (selectedTicketId) {
    list.hidden = true;
    detail.hidden = false;
    renderTicketDetail(state.tickets.find((ticket) => ticket.id === selectedTicketId));
    return;
  }
  list.hidden = false;
  detail.hidden = true;

  if (!state.tickets.length) {
    list.appendChild(node('p', 'automation-tool-empty', 'No automation tickets yet.'));
    return;
  }
  const groups = [
    {
      title: 'In progress',
      states: new Set(['draft', 'queued', 'waking', 'ready', 'prompting', 'llm_working',
        'reading_files', 'sending_files', 'sending_tree', 'applying']),
      empty: 'No active tickets.',
    },
    {
      title: 'Ready for human review',
      className: 'automation-tool-ticket-group-review',
      states: new Set(['awaiting_human_review']),
      empty: 'Nothing is waiting for review.',
    },
    {
      title: 'Completed',
      states: new Set(['done']),
      empty: 'No tickets have been marked reviewed.',
    },
    {
      title: 'Failed or cancelled',
      states: new Set(['failed', 'cancelled']),
      empty: 'No tickets need attention.',
    },
  ];
  for (const group of groups) {
    const tickets = state.tickets
      .filter((ticket) => group.states.has(ticket.state))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    const section = node('section', 'automation-tool-ticket-group ' + (group.className || ''));
    const title = node('h3', 'automation-tool-ticket-group-title', group.title);
    title.appendChild(node('span', 'automation-tool-ticket-count', String(tickets.length)));
    section.appendChild(title);
    if (!tickets.length) {
      section.appendChild(node('p', 'automation-tool-empty', group.empty));
    } else {
      for (const ticket of tickets) section.appendChild(renderTicket(ticket));
    }
    list.appendChild(section);
  }
  if (focusedTicketId) {
    const focused = list.querySelector('[data-ticket-id="' + CSS.escape(focusedTicketId) + '"]');
    focused?.scrollIntoView({ block: 'nearest' });
    focusedTicketId = '';
  }
}

function renderTicket(ticket) {
  const card = node('article', 'automation-tool-ticket');
  card.dataset.state = String(ticket.state || 'unknown').replace(/[^a-z0-9_-]/gi, '');
  card.dataset.ticketId = ticket.id;
  const header = node('button', 'automation-tool-ticket-header');
  header.type = 'button';
  const title = node('span', 'automation-tool-ticket-title', ticket.title || ticket.repoName);
  const badge = node('span', 'automation-tool-state', ticket.state.replace(/_/g, ' '));
  header.append(title, badge);
  header.addEventListener('click', () => {
    if (state.expanded.has(ticket.id)) state.expanded.delete(ticket.id);
    else state.expanded.add(ticket.id);
    renderTickets();
  });
  card.appendChild(header);
  const meta = node('p', 'automation-tool-ticket-meta',
    [ticket.repoName, ticket.accountId, 'round ' + ticket.round, duration(ticket)].filter(Boolean).join(' · '));
  card.appendChild(meta);
  if (ticket.error) card.appendChild(node('p', 'automation-tool-error', ticket.error));
  if (state.expanded.has(ticket.id) || ticket.id === focusedTicketId) {
    const log = node('div', 'automation-tool-log');
    for (const entry of (ticket.log || []).slice(-40)) {
      log.appendChild(node('p', 'automation-tool-log-line', (entry.level ? entry.level + ': ' : '') + entry.msg));
    }
    card.appendChild(log);
  }
  const actions = node('div', 'automation-tool-ticket-actions');
  if (!['done', 'failed', 'cancelled'].includes(ticket.state)) {
    actionButton(actions, 'Cancel', async () => runAction(() => api().cancel(ticket.id)));
  }
  if (ticket.state === 'awaiting_human_review') {
    actionButton(actions, 'Mark reviewed', async () => runAction(() => api().markReviewed(ticket.id)));
    actionButton(actions, 'Revert', async () => revertTicket(ticket));
  }
  actionButton(actions, 'Remove ticket', async () => deleteTicket(ticket));
  actionButton(actions, 'View', async () => {
    selectedTicketId = ticket.id;
    state.showTickets = true;
    renderTickets();
  });
  actionButton(actions, 'Open flow tool', async () => {
    const result = await api().openFlowTool(ticket.repoPath);
    if (!result || !result.ok) notice((result && result.error) || 'Could not open Flow Tool', true);
  });
  card.appendChild(actions);
  return card;
}

function renderTicketDetail(ticket) {
  const detail = root.querySelector('[data-ticket-detail]');
  detail.replaceChildren();
  const toolbar = node('div', 'automation-tool-ticket-detail-toolbar');
  const back = node('button', '', 'Back to tickets');
  back.type = 'button';
  back.addEventListener('click', () => {
    selectedTicketId = '';
    renderTickets();
  });
  toolbar.appendChild(back);
  detail.appendChild(toolbar);
  if (!ticket) {
    detail.appendChild(node('p', 'automation-tool-empty', 'This ticket is no longer available in the current filter.'));
    return;
  }

  const heading = node('div', 'automation-tool-ticket-detail-heading');
  heading.appendChild(node('h2', '', ticket.title || ticket.repoName || 'Automation ticket'));
  heading.appendChild(node('span', 'automation-tool-state', String(ticket.state || 'unknown').replace(/_/g, ' ')));
  detail.appendChild(heading);
  detail.appendChild(node('p', 'automation-tool-ticket-meta',
    [ticket.repoName, ticket.repoPath, ticket.accountId, 'round ' + ticket.round].filter(Boolean).join(' · ')));
  if (ticket.error) detail.appendChild(node('p', 'automation-tool-error automation-tool-ticket-detail-error', ticket.error));

  if (ticket.failedFiles && ticket.failedFiles.length) {
    const failures = node('section', 'automation-tool-ticket-failures');
    failures.appendChild(node('h3', '', 'Files not applied'));
    for (const file of ticket.failedFiles) {
      failures.appendChild(node('p', '', file.path + ' — ' + file.reason));
    }
    detail.appendChild(failures);
  }

  const timeline = node('div', 'automation-tool-timeline');
  timeline.appendChild(node('h3', '', 'Activity timeline'));
  const entries = ticketTimeline(ticket);
  entries.sort((a, b) => (a.at || 0) - (b.at || 0));
  if (!entries.length) timeline.appendChild(node('p', 'automation-tool-empty', 'No activity recorded.'));
  for (const entry of entries) {
    const item = node('article', 'automation-tool-timeline-item');
    item.dataset.kind = String(entry.kind || 'activity').replace(/[^a-z0-9_-]/gi, '');
    const header = node('div', 'automation-tool-timeline-header');
    const title = entry.kind === 'state' && entry.from && entry.to
      ? entry.from + ' -> ' + entry.to
      : entry.title || entry.kind || 'Activity';
    header.appendChild(node('strong', '', title));
    const at = Number(entry.at);
    if (Number.isFinite(at) && at > 0) {
      const time = node('time', 'automation-tool-timeline-time', new Date(at).toLocaleString());
      time.dateTime = new Date(at).toISOString();
      header.appendChild(time);
    }
    item.appendChild(header);
    if (entry.text) item.appendChild(node('pre', 'automation-tool-timeline-text', entry.text));
    timeline.appendChild(item);
  }
  detail.appendChild(timeline);
}

function ticketTimeline(ticket) {
  const entries = Array.isArray(ticket.timeline) ? ticket.timeline.slice() : [];
  if (ticket.prompt && !entries.some((entry) => entry.kind === 'task')) entries.push({
    at: ticket.createdAt,
    kind: 'task',
    title: 'Task submitted',
    text: ticket.prompt,
  });
  const stateKeys = new Set(entries
    .filter((entry) => entry.kind === 'state')
    .map((entry) => [entry.at, entry.from, entry.to].join('|')));
  for (const event of ticket.events || []) {
    const key = [event.at, event.from, event.to].join('|');
    if (stateKeys.has(key)) continue;
    stateKeys.add(key);
    entries.push({
      at: event.at,
      kind: 'state',
      title: event.to,
      text: event.note,
      from: event.from,
      to: event.to,
    });
  }
  const logKeys = new Set(entries
    .filter((entry) => entry.kind === 'log')
    .map((entry) => [entry.at, entry.title, entry.text].join('|')));
  const stateLogKeys = new Set((ticket.events || []).map((event) => [event.at, event.note].join('|')));
  for (const entry of ticket.log || []) {
    const title = entry.level || 'info';
    const text = entry.msg;
    if (stateLogKeys.has([entry.at, text].join('|')) || logKeys.has([entry.at, title, text].join('|'))) continue;
    logKeys.add([entry.at, title, text].join('|'));
    entries.push({ at: entry.at, kind: 'log', title, text });
  }
  return entries;
}

async function deleteTicket(ticket) {
  const active = !['done', 'failed', 'cancelled', 'awaiting_human_review'].includes(ticket.state);
  const confirmed = await confirmRemoveTicket(active);
  if (!confirmed) return;
  state.deleted.add(ticket.id);
  try {
    const result = await api().delete(ticket.id);
    if (!result || !result.ok) throw new Error((result && result.error) || 'Ticket deletion failed');
    state.tickets = state.tickets.filter((item) => item.id !== ticket.id);
    state.expanded.delete(ticket.id);
    renderTickets();
    await refresh();
  } catch (err) {
    state.deleted.delete(ticket.id);
    throw err;
  }
}

function confirmRemoveTicket(active) {
  const modal = root.querySelector('[data-remove-dialog]');
  const title = modal.querySelector('#automation-remove-title');
  const description = modal.querySelector('#automation-remove-description');
  const confirmButton = modal.querySelector('[data-action="confirm-remove"]');
  title.textContent = active ? 'Cancel and remove ticket?' : 'Remove ticket?';
  description.textContent = active
    ? 'This cancels the running job and permanently removes its local ticket, prompt, and logs. The chat in the selected AI account is not deleted.'
    : 'This permanently removes the local ticket, prompt, and logs. The chat in the selected AI account is not deleted.';
  confirmButton.textContent = active ? 'Cancel job and remove' : 'Remove ticket';

  return new Promise((resolve) => {
    removeDialogResolver = resolve;
    modal.hidden = false;
    modal.querySelector('[data-action="cancel-remove"]').focus();
    removeDialogKeyHandler = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        finishRemoveDialog(false);
      } else if (event.key === 'Tab') {
        const buttons = Array.from(modal.querySelectorAll('button'));
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', removeDialogKeyHandler);
  });
}

function finishRemoveDialog(confirmed) {
  const modal = root && root.querySelector('[data-remove-dialog]');
  if (modal) modal.hidden = true;
  if (removeDialogKeyHandler) {
    document.removeEventListener('keydown', removeDialogKeyHandler);
    removeDialogKeyHandler = null;
  }
  const resolve = removeDialogResolver;
  removeDialogResolver = null;
  if (resolve) resolve(confirmed);
}

function actionButton(parent, label, action) {
  const button = node('button', '', label);
  button.type = 'button';
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    action().catch((err) => notice(err.message, true));
  });
  parent.appendChild(button);
}

function duration(ticket) {
  const ms = Math.max(0, (ticket.updatedAt || Date.now()) - (ticket.createdAt || Date.now()));
  return Math.floor(ms / 60000) + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');
}

async function runAction(action) {
  const result = await action();
  if (!result || !result.ok) throw new Error((result && result.error) || 'Ticket action failed');
  await refresh();
}

async function revertTicket(ticket) {
  if (!window.confirm('Revert files applied by this automation ticket?')) return;
  let result = await api().revert(ticket.id);
  if (result && result.needsForce) {
    if (!window.confirm('Some files changed since they were applied. Force the revert?')) return;
    result = await api().revert(ticket.id, { force: true });
  }
  if (!result || !result.ok) throw new Error((result && result.error) || 'Revert failed');
  await refresh();
}

export async function refresh() {
  if (!root || state.busy) return;
  state.busy = true;
  try {
    const filter = {
      repoPath: root.querySelector('[name="filterRepo"]').value || undefined,
    };
    const [tickets, reviews, repos, accounts] = await Promise.all([
      api().list(filter),
      api().list({ state: 'awaiting_human_review' }),
      api().getRepos(),
      api().getAccounts(),
    ]);
    if (!tickets.ok) throw new Error(tickets.error || 'Could not load tickets');
    if (!reviews.ok) throw new Error(reviews.error || 'Could not load review count');
    if (!repos.ok) throw new Error(repos.error || 'Could not load repositories');
    state.tickets = (tickets.tickets || []).filter((ticket) => !state.deleted.has(ticket.id));
    state.reviewCount = (reviews.tickets || []).filter((ticket) => !ticket.reviewAcked).length;
    state.repos = repos.repos || [];
    state.accounts = accounts.accounts || [];
    renderSelects();
    renderTickets();
    notice(accounts.ok ? '' : 'Researcher unavailable: ' + accounts.error, !accounts.ok);
  } finally {
    state.busy = false;
  }
}

export function render(container, focusTicketId) {
  root = container;
  root.innerHTML = automationTemplate();
  root.querySelector('[data-action="cancel-remove"]').addEventListener('click', () => finishRemoveDialog(false));
  root.querySelector('[data-action="confirm-remove"]').addEventListener('click', () => finishRemoveDialog(true));
  root.querySelector('[data-remove-dialog]').addEventListener('click', (event) => {
    if (event.target === event.currentTarget) finishRemoveDialog(false);
  });
  focusedTicketId = focusTicketId || '';
  if (focusedTicketId) state.expanded.add(focusedTicketId);
  state.showTickets = !!focusedTicketId;
  root.querySelector('[data-action="toggle-tickets"]').addEventListener('click', () => {
    state.showTickets = !state.showTickets;
    renderTickets();
  });
  root.querySelector('[data-action="new-ticket"]').addEventListener('click', () => {
    selectedTicketId = '';
    state.showTickets = false;
    root.querySelector('[name="prompt"]').focus();
    renderTickets();
  });
  root.querySelector('[data-action="refresh"]').addEventListener('click', () => {
    refresh().catch((err) => notice(err.message, true));
  });
  root.querySelector('[name="filterRepo"]').addEventListener('change', () => {
    refresh().catch((err) => notice(err.message, true));
  });
  root.querySelector('.automation-tool-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const prompt = form.elements.prompt.value.trim();
    const repoPath = form.elements.repo.value;
    const accountId = form.elements.account.value;
    const account = state.accounts.find((item) => item.tabId === accountId);
    if (!prompt || !repoPath || !account) return notice('Choose a repository, an available account, and enter a prompt.', true);
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    notice('Starting ticket…');
    try {
      const result = await api().create({
        repoPath,
        repoName: state.repos.find((item) => item.path === repoPath)?.name,
        prompt,
        accountId,
        serviceId: account.serviceId,
      });
      if (!result || !result.ok) throw new Error((result && result.error) || 'Ticket could not be started');
      form.elements.prompt.value = '';
      notice('Ticket sent.');
      state.showTickets = true;
      await refresh();
      focusedTicketId = result.ticket && result.ticket.id;
      renderTickets();
    } catch (err) {
      notice(err.message, true);
      state.showTickets = true;
      try {
        await refresh();
      } catch (refreshError) {
        notice(err.message + ' Ticket status could not be refreshed: ' + refreshError.message, true);
      }
    } finally {
      button.disabled = false;
    }
  });
  api().onTicket((ticket) => {
    if (state.deleted.has(ticket.id)) return;
    const repoFilter = root.querySelector('[name="filterRepo"]').value;
    const matches = !repoFilter || ticket.repoPath === repoFilter;
    const index = state.tickets.findIndex((item) => item.id === ticket.id);
    if (!matches && index >= 0) state.tickets.splice(index, 1);
    else if (matches && index < 0) state.tickets.unshift(ticket);
    else if (matches) state.tickets[index] = ticket;
    renderTickets();
    api().list({ state: 'awaiting_human_review' }).then((result) => {
      if (!result || !result.ok) return;
      state.reviewCount = (result.tickets || []).filter((item) => !item.reviewAcked).length;
      renderTickets();
    }).catch((err) => notice(err.message, true));
  });
  return refresh();
}

export function setFocusedTicket(ticketId) {
  focusedTicketId = ticketId || '';
  if (focusedTicketId) state.expanded.add(focusedTicketId);
  renderTickets();
}
