import { state } from './state.js';
import { automationTemplate } from './template.js';
import { state as appState } from '../app_manager/appState.js';
import {
  computeSteps,
  statusText,
  ticketTimeline,
  entriesForStep,
  categoryOf,
  stateLabel,
  fmtDuration,
  timeAgo,
} from './flow.js';
import {
  createBot,
  botMood,
  botColor,
  agentLine,
  agentStatusEl,
  typingDots,
  liveStamp,
  startLiveTicker,
} from './pixelBot.js';
import { openModal } from '../utils/uiModal.js';
import { newTicketFormTemplate } from './template.js';
import { onTicketEvent, setCount as setReviewCount } from './badge.js';
import { openPromptStation } from './promptStation.js';
import { mountTargetPicker, readTarget } from './targetPicker.js';


let newTicketModal = null;

const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'active', label: 'In progress' },
  { key: 'review', label: 'Needs review' },
  { key: 'done', label: 'Completed' },
  { key: 'failed', label: 'Failed' },
];

const ICON_PATHS = {
  check: '<path d="M3 8.5l3 3 7-7"/>',
  x: '<path d="M4 4l8 8M12 4l-8 8"/>',
  user: '<circle cx="8" cy="5.5" r="2.5"/><path d="M3 13.5a5 5 0 0 1 10 0"/>',
  back: '<path d="M10 3L5 8l5 5"/>',
};

let root = null;
let firstLoad = false;
let ticketListenerBound = false;
let removeDialogResolver = null;
let removeDialogKeyHandler = null;

function node(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function icon(name) {
  const el = node('span', 'atk-icon');
  el.innerHTML = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" '
    + 'stroke-linecap="round" stroke-linejoin="round">' + ICON_PATHS[name] + '</svg>';
  return el;
}

function api() {
  return window.electronAPI.automationTickets;
}

async function openAppliedChanges(ticket) {
  const result = await api().openFlowTool(ticket.repoPath, ticket.historyId);
  if (!result || !result.ok) {
    throw new Error((result && result.error) || 'Could not open applied changes in Flow Tool');
  }
}

function notice(text, error = false) {
  const el = root && root.querySelector('.atk-notice');
  if (!el) return;
  el.textContent = text || '';
  el.dataset.error = String(error);
}

function safeKey(value) {
  return String(value || '').replace(/[^a-z0-9_-]/gi, '');
}

function selectedTicket() {
  return state.tickets.find((ticket) => ticket.id === state.selectedId);
}

function renderSelects() {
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
  if (newTicketModal) fillNewTicketSelects(newTicketModal.el);
}
function fillNewTicketSelects(scope) {
  const repo = scope.querySelector('[name="repo"]');
  const account = scope.querySelector('[name="account"]');
  if (!repo || !account) return;
  const previousRepo = repo.value;
  const previousAccount = account.value;
  repo.replaceChildren();
  for (const item of state.repos) {
    const option = node('option', '', item.name + (item.active ? ' (current)' : ''));
    option.value = item.path;
    repo.appendChild(option);
  }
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
    const option = node('option', '', item.serviceName + ' \u00b7 ' + item.tabId + ' \u00b7 ' + item.state);
    option.value = item.tabId;
    option.disabled = !['active', 'asleep'].includes(item.state);
    account.appendChild(option);
  }
  const previouslySelected = state.accounts.find((item) => item.tabId === previousAccount
    && ['active', 'asleep'].includes(item.state));
  const available = previouslySelected || state.accounts.find((item) => ['active', 'asleep'].includes(item.state));
  if (available) account.value = available.tabId;
}

const MAX_IMAGES = 5;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
let pendingImages = [];

function imageNote(scope, text, error) {
  const el = scope.querySelector('[data-images-note]');
  if (!el) return;
  el.textContent = text || '';
  el.style.color = error ? 'var(--red)' : '';
}

function readImageFile(file, index) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read ' + (file.name || 'image')));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const comma = dataUrl.indexOf(',');
      const ext = file.type === 'image/jpeg' ? 'jpg' : file.type.split('/')[1] || 'png';
      const generic = !file.name || file.name === 'image.png';
      resolve({
        name: generic ? 'pasted-' + Date.now() + '-' + index + '.' + ext : file.name,
        mimeType: file.type,
        size: file.size,
        dataBase64: dataUrl.slice(comma + 1),
        previewUrl: dataUrl,
      });

    };
    reader.readAsDataURL(file);
  });
}

function renderImageList(scope, bag = pendingImages) {
  const list = scope.querySelector('[data-images-list]');
  if (!list) return;
  list.replaceChildren();
  bag.forEach((image, index) => {
    const item = node('div');
    item.style.cssText = 'display:flex;align-items:center;gap:10px';
    const thumb = document.createElement('img');
    thumb.src = image.previewUrl;
    thumb.alt = image.name;
    thumb.style.cssText = 'width:56px;height:56px;object-fit:cover;border-radius:6px;border:1px solid var(--border-default)';
    const label = node('span', 'atk-muted', image.name + ' \u00b7 ' + Math.max(1, Math.round(image.size / 1024)) + ' KB');
    label.style.flex = '1';
    label.style.overflowWrap = 'anywhere';
    const remove = node('button', 'atk-btn atk-btn--ghost', 'Remove');
    remove.type = 'button';
    remove.addEventListener('click', () => {
      bag.splice(index, 1);
      imageNote(scope, '', false);
      renderImageList(scope, bag);
    });
    item.append(thumb, label, remove);
    list.appendChild(item);
  });
}

async function addImageFiles(files, scope, bag = pendingImages) {
  const problems = [];
  let index = 0;
  for (const file of files) {
    if (bag.length >= MAX_IMAGES) {
      problems.push('Up to ' + MAX_IMAGES + ' images per message.');
      break;
    }
    if (!IMAGE_TYPES.includes(file.type)) {
      problems.push((file.name || 'File') + ' is not PNG, JPEG, GIF or WebP.');
      continue;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      problems.push((file.name || 'Image') + ' is larger than 8 MB.');
      continue;
    }
    try {
      index += 1;
      bag.push(await readImageFile(file, index));
    } catch (err) {
      problems.push(err.message);
    }
  }
  imageNote(scope, problems.join(' '), problems.length > 0);
  renderImageList(scope, bag);
}

function wireImageInputs(scope, bag = pendingImages) {
  const addButton = scope.querySelector('[data-images-add]');
  const fileInput = scope.querySelector('[name="imageFile"]');
  if (addButton && fileInput) {
    addButton.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const files = Array.from(fileInput.files || []);
      fileInput.value = '';
      addImageFiles(files, scope, bag);
    });
  }
  scope.addEventListener('paste', (event) => {
    const items = Array.from((event.clipboardData && event.clipboardData.items) || []);
    const files = items
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter(Boolean);
    if (!files.length) return;
    event.preventDefault();
    addImageFiles(files, scope, bag);
  });
  renderImageList(scope, bag);
}
async function submitNewTicket({ el }) {
  const prompt = el.querySelector('[name="prompt"]').value.trim();
  const repoPath = el.querySelector('[name="repo"]').value;
  const tab = readTarget(el);
  const accountId = tab ? tab.accountId : el.querySelector('[name="account"]').value;
  const account = tab ? { serviceId: 'claude' } : state.accounts.find((item) => item.tabId === accountId);
  if (!prompt || !repoPath || !account) {
    throw new Error('Choose a repository, an available account or tab, and enter a prompt.');
  }
  const result = await api().create({
    repoPath,
    repoName: state.repos.find((item) => item.path === repoPath)?.name,

    prompt,
    accountId,
    tabId: tab ? tab.id : '',
    serviceId: account.serviceId,
    images: pendingImages.map((image) => ({
      name: image.name,
      mimeType: image.mimeType,
      size: image.size,
      dataBase64: image.dataBase64,
    })),
  });
  if (!result || !result.ok) throw new Error((result && result.error) || 'Ticket could not be started');
  pendingImages = [];
  notice('Ticket sent.');
  try {
    await refresh();
  } catch (refreshError) {
    notice('Ticket status could not be refreshed: ' + refreshError.message, true);
  }
  if (result.ticket && result.ticket.id) openDetail(result.ticket.id);
  else setView('tickets');
}

function openNewTicketModal() {
  if (newTicketModal) return;
  pendingImages = [];
  newTicketModal = openModal({
    title: 'New automation ticket',
    bodyHtml: newTicketFormTemplate(),
    submitText: 'Send ticket',

    onClose: () => {
      newTicketModal = null;
      pendingImages = [];
    },
    onMount: (modal) => {
      modal.el.style.zIndex = '10001';
      fillNewTicketSelects(modal.el);
      wireImageInputs(modal.el);
      mountTargetPicker(modal.el);
    },
    onSubmit: submitNewTicket,
  });
}
export function showNewTicket() {
  openNewTicketModal();
}

function renderChrome() {
  const count = root.querySelector('[data-count]');
  const normalCount = state.tickets.filter((ticket) => !ticket.passive).length;
  count.hidden = !normalCount;
  count.textContent = String(normalCount);
  const passiveCount = root.querySelector('[data-passive-count]');
  const passiveTotal = state.tickets.filter((ticket) => ticket.passive).length;
  passiveCount.hidden = !passiveTotal;
  passiveCount.textContent = String(passiveTotal);
  const review = root.querySelector('[data-review]');
  const normalReviewCount = state.tickets.filter((ticket) => !ticket.passive
    && ticket.state === 'awaiting_human_review' && !ticket.reviewAcked).length;
  review.hidden = !normalReviewCount;
  review.textContent = normalReviewCount + ' to review';
  const passiveReview = root.querySelector('[data-passive-review]');
  const passiveReviewCount = state.tickets.filter((ticket) => ticket.passive
    && ticket.state === 'awaiting_human_review' && !ticket.reviewAcked).length;
  passiveReview.hidden = !passiveReviewCount;
  passiveReview.textContent = passiveReviewCount + ' to review';
  const heading = root.closest('.automation-tool-panel')?.querySelector('.automation-tool-panel-title');
  if (heading) heading.textContent = state.reviewCount ? 'Automation · ' + state.reviewCount + ' review needed' : 'Automation';
}

function renderAll() {
  if (!root) return;
  renderChrome();
  if (state.view === 'tickets' || state.view === 'passive') renderList();
  else if (state.view === 'detail') renderDetail();
  startLiveTicker(root);
}

function setView(view) {
  if (!root) return;
  if (view === 'tickets' && state.view === 'detail' && state.listView === 'passive') view = 'passive';
  if (view !== 'detail') state.listView = view;
  state.view = view;
  const activePane = view === 'passive' ? 'tickets' : view;
  for (const pane of root.querySelectorAll('[data-pane]')) pane.hidden = pane.dataset.pane !== activePane;
  for (const tab of root.querySelectorAll('[data-view]')) {
    const activeListView = view === 'detail' ? state.listView : view;
    const on = tab.dataset.view === activeListView;
    tab.classList.toggle('active', on);
    tab.setAttribute('aria-selected', String(on));
  }
  renderAll();
}

function openDetail(ticketId) {
  state.selectedId = ticketId;
  state.selectedStep = null;
  setView('detail');
}

function actionButton(parent, label, action, variant) {
  const button = node('button', 'atk-btn' + (variant ? ' atk-btn--' + variant : ''), label);
  button.type = 'button';
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    action().catch((err) => notice(err.message, true));
  });
  parent.appendChild(button);
  return button;
}

function pill(ticket) {
  const el = node('span', 'atk-pill', stateLabel(ticket.state));
  el.dataset.category = categoryOf(ticket.state);
  return el;
}

function canRetryPrompt(ticket) {
  return ticket.state === 'failed'
    && /^prompt_failed: (?:prompt_text_not_in_composer|send_not_ready|input_disabled|no_input)/.test(String(ticket.error || ''));
}

function ticketActions(ticket, parent, withOpen) {
  if (withOpen) {
    actionButton(parent, 'Open', async () => openDetail(ticket.id), 'primary');
  }
  if (canRetryPrompt(ticket)) {
    actionButton(parent, 'Retry prompt', async () => runAction(() => api().retryPrompt(ticket.id)), 'primary');
  }
  if (ticket.state === 'awaiting_human_review') {
    actionButton(parent, 'Mark reviewed', async () => runAction(() => api().markReviewed(ticket.id)), 'success');
    actionButton(parent, 'Revert', async () => revertTicket(ticket), 'warn');
  }
  if (!['done', 'failed', 'cancelled'].includes(ticket.state)) {
    actionButton(parent, 'Cancel', async () => runAction(() => api().cancel(ticket.id)), 'warn');
  }
  if (!withOpen) {
    actionButton(parent, 'Open flow tool', async () => {
      await openAppliedChanges(ticket);
    });
  }
  actionButton(parent, 'Remove', async () => deleteTicket(ticket), 'danger');
}

function ticketsForListView() {
  return state.tickets.filter((ticket) => (
    state.listView === 'passive' ? ticket.passive === true : ticket.passive !== true
  ));
}

function visibleTickets() {
  const query = state.query.trim().toLowerCase();
  return ticketsForListView().filter((ticket) => {
    if (state.filter !== 'all' && categoryOf(ticket.state) !== state.filter) return false;
    if (!query) return true;
    return [ticket.title, ticket.repoName, ticket.id, ticket.prompt]
      .some((value) => String(value || '').toLowerCase().includes(query));
  });
}

function renderList() {
  const chips = root.querySelector('[data-chips]');
  const list = root.querySelector('[data-list]');
  const currentTickets = ticketsForListView();
  chips.replaceChildren();
  for (const filter of FILTERS) {
    const count = filter.key === 'all'
      ? currentTickets.length
      : currentTickets.filter((ticket) => categoryOf(ticket.state) === filter.key).length;
    const chip = node('button', 'atk-chip');
    chip.type = 'button';
    chip.dataset.category = filter.key;
    chip.setAttribute('aria-pressed', String(state.filter === filter.key));
    chip.append(node('span', '', filter.label), node('span', 'atk-chip-count', String(count)));
    chip.addEventListener('click', () => {
      state.filter = filter.key;
      renderList();
    });
    chips.appendChild(chip);
  }
  list.replaceChildren();
  const items = visibleTickets().sort((a, b) => b.updatedAt - a.updatedAt);
  if (!items.length) {
    const empty = node('div', 'atk-empty');
    const hasTickets = currentTickets.length > 0;
    empty.appendChild(node('strong', '', hasTickets
      ? 'No tickets match this filter.'
      : state.listView === 'passive' ? 'No passive sessions detected yet.' : 'No automation tickets yet.'));
    empty.appendChild(node('span', '', hasTickets
      ? 'Try another status or clear the search.'
      : state.listView === 'passive'
        ? 'Marked replies received from AI Tabs will appear here with their activity.'
        : 'Create a ticket and it will appear here.'));
    list.appendChild(empty);
    return;
  }
  for (const ticket of items) {
    try {
      list.appendChild(renderRow(ticket));
    } catch (error) {
      console.error('[Automation] Could not render ticket row:', ticket && ticket.id, error);
      const row = node('article', 'atk-row');
      row.dataset.category = 'failed';
      row.appendChild(node('strong', 'atk-row-title', ticket.title || ticket.repoName || ticket.id || 'Ticket'));
      const message = error instanceof Error ? error.message : String(error);
      row.appendChild(node('p', 'atk-error-line', 'Could not render this ticket: ' + message));
      list.appendChild(row);
    }
  }
}

function renderRow(ticket) {
  const { steps, current } = computeSteps(ticket);
  const mood = botMood(ticket.state);
  const row = node('article', 'atk-row');
  row.dataset.category = categoryOf(ticket.state);
  row.dataset.ticketId = ticket.id;
  row.dataset.mood = mood;
  row.style.setProperty('--bot', botColor(ticket.id));

  const main = node('button', 'atk-row-main');
  main.type = 'button';
  const top = node('div', 'atk-row-top');
  const info = node('div', 'atk-row-info');
  info.append(node('span', 'atk-row-title', ticket.title || ticket.repoName), agentStatusEl(ticket));
  top.append(createBot(ticket.id, mood, 48), info, pill(ticket));
  const mini = node('div', 'atk-mini');
  for (const step of steps) {
    const seg = node('span', 'atk-mini-seg');
    seg.dataset.status = step.status;
    seg.title = step.def.label + ' - ' + statusText(step);
    mini.appendChild(seg);
  }
  const meta = node('div', 'atk-row-meta');
  const parts = [
    ticket.repoName,
    'Step ' + (current + 1) + ' of ' + steps.length + ' \u00b7 ' + steps[current].def.label,
    'round ' + ticket.round,
    timeAgo(ticket.updatedAt),
  ].filter(Boolean);
  meta.textContent = parts.join('  \u00b7  ');
  main.append(top, mini, meta);
  if (ticket.state === 'awaiting_human_review') {
    const flag = node('div', 'atk-flag');
    flag.append(icon('user'), node('span', '', 'Waiting for your review'));
    main.appendChild(flag);
  }
  if (ticket.error) main.appendChild(node('p', 'atk-error-line', ticket.error));
  main.addEventListener('click', () => openDetail(ticket.id));
  row.appendChild(main);

  const actions = node('div', 'atk-row-actions');
  if (canRetryPrompt(ticket)) {
    actionButton(actions, 'Retry prompt', async () => runAction(() => api().retryPrompt(ticket.id)), 'primary');
  }
  if (ticket.state === 'awaiting_human_review') {
    actionButton(actions, 'Mark reviewed', async () => runAction(() => api().markReviewed(ticket.id)), 'success');
  }
  if (!['done', 'failed', 'cancelled'].includes(ticket.state)) {
    actionButton(actions, 'Cancel', async () => runAction(() => api().cancel(ticket.id)), 'warn');
  }
  actionButton(actions, 'Remove', async () => deleteTicket(ticket), 'danger');
  row.appendChild(actions);
  return row;
}

function renderFlow(ticket, steps, selectedIndex) {
  const wrap = node('div', 'atk-flow');
  const track = node('ol', 'atk-steps');
  const mood = botMood(ticket.state);
  const currentIndex = steps.findIndex((step) => step.status !== 'done' && step.status !== 'pending');
  const botIndex = currentIndex >= 0 ? currentIndex : steps.length - 1;
  steps.forEach((step, i) => {
    if (i > 0) {
      const link = node('li', 'atk-link');
      link.setAttribute('aria-hidden', 'true');
      link.dataset.status = steps[i - 1].status === 'done' ? step.status : 'pending';
      track.appendChild(link);
    }
    const item = node('li', 'atk-step-item');
    item.dataset.index = String(i);
    const card = node('button', 'atk-step');
    card.type = 'button';
    card.dataset.status = step.status;
    if (step.def.human) card.dataset.human = 'true';
    const expanded = i === selectedIndex;
    card.setAttribute('aria-pressed', String(expanded));
    card.setAttribute('aria-expanded', String(expanded));
    card.setAttribute('aria-label', 'Step ' + (i + 1) + ': ' + step.def.label + ', '
      + statusText(step) + '. ' + (expanded ? 'Hide' : 'View') + ' details.');

    const head = node('div', 'atk-step-head');
    const badge = node('span', 'atk-badge');
    if (step.status === 'done') badge.appendChild(icon('check'));
    else if (step.status === 'failed' || step.status === 'cancelled') badge.appendChild(icon('x'));
    else badge.textContent = String(i + 1);
    head.appendChild(badge);
    if (step.def.human) {
      const tag = node('span', 'atk-human-tag');
      tag.append(icon('user'), node('span', '', 'You'));
      head.appendChild(tag);
    }
    if (i === botIndex) head.appendChild(createBot(ticket.id, mood, 30));
    card.appendChild(head);
    card.appendChild(node('span', 'atk-step-no', 'Step ' + (i + 1) + ' of ' + steps.length));
    card.appendChild(node('strong', 'atk-step-label', step.def.label));
    card.appendChild(node('span', 'atk-step-status', statusText(step)));
    card.appendChild(node('span', 'atk-step-toggle', expanded ? 'Hide details' : 'View details'));

    const foot = node('span', 'atk-step-foot');
    const live = step.status === 'active' || step.status === 'waiting';
    const lastWindow = step.windows[step.windows.length - 1];
    if (live && lastWindow) {
      const stamp = node('span', 'atk-step-live');
      liveStamp(stamp, lastWindow[0], step.duration - Math.max(0, lastWindow[1] - lastWindow[0]), '');
      foot.appendChild(stamp);
      if (step.visits > 1) foot.appendChild(document.createTextNode(' \u00b7 ' + step.visits + ' visits'));
    } else {
      const parts = [];
      if (step.duration > 0) parts.push(fmtDuration(step.duration));
      if (step.visits > 1) parts.push(step.visits + ' visits');
      foot.textContent = parts.join(' \u00b7 ') || ' ';
    }
    card.appendChild(foot);
    card.addEventListener('click', () => {
      if (step.def.human && step.status === 'waiting' && ticket.historyId) {
        openAppliedChanges(ticket).catch((err) => notice(err.message, true));
        return;
      }
      state.selectedStep = expanded ? -1 : i;
      renderDetail();
    });
    item.appendChild(card);
    track.appendChild(item);
  });
  wrap.appendChild(track);
  return wrap;
}

function renderEntry(entry) {
  const tags = {
    state: 'state',
    log: 'log',
    outbound: 'sent',
    reply: 'AI reply',
    task: 'task',
  };
  const kind = safeKey(entry.kind || 'activity');
  const item = node('article', 'atk-entry');
  item.dataset.kind = kind;
  const head = node('div', 'atk-entry-head');
  const title = entry.kind === 'state' && entry.from && entry.to
    ? stateLabel(entry.from) + ' -> ' + stateLabel(entry.to)
    : entry.title || entry.kind || 'Activity';
  const left = node('div', 'atk-entry-left');
  left.appendChild(node('span', 'atk-entry-tag', tags[kind] || kind));
  left.appendChild(node('strong', '', title));
  head.appendChild(left);
  const at = Number(entry.at);
  if (Number.isFinite(at) && at > 0) {
    const time = node('time', 'atk-entry-time', new Date(at).toLocaleString());
    time.dateTime = new Date(at).toISOString();
    head.appendChild(time);
  }
  item.appendChild(head);
  if (entry.text) item.appendChild(node('pre', 'atk-entry-text', entry.text));
  return item;
}

function renderStepPanel(ticket, step, entries) {
  const panel = node('section', 'atk-card atk-step-panel');
  panel.dataset.status = step.status;
  const head = node('div', 'atk-step-panel-head');
  const title = node('div', 'atk-step-panel-title');
  title.appendChild(node('h3', '', 'Step ' + (step.index + 1) + ' \u00b7 ' + step.def.label));
  const chip = node('span', 'atk-status-chip', statusText(step));
  chip.dataset.status = step.status;
  title.appendChild(chip);
  head.appendChild(title);
  const facts = [];
  if (step.enteredAt) facts.push('Started ' + new Date(step.enteredAt).toLocaleTimeString());
  if (step.duration > 0) facts.push('Took ' + fmtDuration(step.duration));
  if (step.visits > 1) facts.push(step.visits + ' visits across rounds');
  facts.push(entries.length + ' event' + (entries.length === 1 ? '' : 's'));
  head.appendChild(node('span', 'atk-step-panel-facts', facts.join('  \u00b7  ')));
  panel.appendChild(head);
  panel.appendChild(node('p', 'atk-step-desc', step.def.desc));

  if (step.status === 'active' || step.status === 'waiting') {
    const live = node('div', 'atk-live');
    live.dataset.status = step.status;
    const text = node('div', 'atk-live-text');
    const line = node('div', 'atk-live-line');
    line.appendChild(node('strong', '', agentLine(ticket)));
    if (step.status === 'active') line.appendChild(typingDots());
    text.appendChild(line);
    const lastWindow = step.windows[step.windows.length - 1];
    if (lastWindow) {
      const sub = node('span', 'atk-live-sub');
      liveStamp(sub, lastWindow[0], step.duration - Math.max(0, lastWindow[1] - lastWindow[0]), 'on this step for ');
      text.appendChild(sub);
    }
    live.append(createBot(ticket.id, botMood(ticket.state), 40), text);
    panel.appendChild(live);
  }

  if (step.def.human && step.status === 'waiting') {
    const callout = node('div', 'atk-callout atk-callout--warn');
    callout.appendChild(node('strong', '', 'Human review needed'));
    callout.appendChild(node('span', '', 'The changes are applied. Check them in the repository, then mark the ticket reviewed or revert it.'));
    const buttons = node('div', 'atk-callout-actions');
    actionButton(buttons, 'Review applied changes', async () => openAppliedChanges(ticket), 'primary');
    actionButton(buttons, 'Mark reviewed', async () => runAction(() => api().markReviewed(ticket.id)), 'success');
    actionButton(buttons, 'Revert', async () => revertTicket(ticket), 'warn');
    callout.appendChild(buttons);

    const form = node('form', 'atk-followup-form');
    const bag = state.followupImages[ticket.id] || (state.followupImages[ticket.id] = []);
    const prompt = node('textarea', 'atk-followup-input');
    prompt.name = 'followup';
    prompt.rows = 3;
    prompt.maxLength = 100000;
    prompt.placeholder = 'Add a follow-up request in this same AI conversation...';
    prompt.setAttribute('aria-label', 'Follow-up prompt for the current AI conversation');
    prompt.value = state.followupDrafts[ticket.id] || '';
    prompt.addEventListener('input', () => {
      state.followupDrafts[ticket.id] = prompt.value;
    });
    const imageRow = node('div');
    imageRow.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap';
    const addImages = node('button', 'atk-btn', 'Add images');
    addImages.type = 'button';
    addImages.setAttribute('data-images-add', '');
    const imageHint = node('span', 'atk-muted', 'or paste an image into the box');
    const imageInput = document.createElement('input');
    imageInput.type = 'file';
    imageInput.name = 'imageFile';
    imageInput.accept = IMAGE_TYPES.join(',');
    imageInput.multiple = true;
    imageInput.hidden = true;
    imageRow.append(addImages, imageHint, imageInput);
    const imageNoteEl = node('span', 'atk-muted');
    imageNoteEl.setAttribute('data-images-note', '');
    const imageList = node('div');
    imageList.setAttribute('data-images-list', '');
    imageList.style.cssText = 'display:flex;flex-direction:column;gap:8px';
    const submit = node('button', 'atk-btn atk-btn--primary', 'Send follow-up');
    submit.type = 'submit';
    form.append(prompt, imageRow, imageNoteEl, imageList, submit);
    wireImageInputs(form, bag);
    const sendFollowup = async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (submit.disabled) return;
      const text = prompt.value.trim();
      if (!text) {
        notice('Enter a follow-up prompt first.', true);
        prompt.focus();
        return;
      }
      const images = bag.map((image) => ({
        name: image.name,
        mimeType: image.mimeType,
        size: image.size,
        dataBase64: image.dataBase64,
      }));
      submit.disabled = true;
      notice('Sending follow-up to the current AI conversation...');
      try {
        const result = await api().sendFollowup(ticket.id, text, images);
        if (!result || !result.ok) {
          throw new Error((result && result.error) || 'Could not send follow-up prompt');
        }
        prompt.value = '';
        bag.length = 0;
        delete state.followupDrafts[ticket.id];
        imageNote(form, '', false);
        renderImageList(form, bag);
        notice('Follow-up sent; waiting for the AI response.');
        await refresh();
      } catch (err) {
        notice(err.message, true);
      } finally {
        submit.disabled = false;
      }
    };
    submit.addEventListener('click', sendFollowup);
    form.addEventListener('submit', sendFollowup);
    callout.appendChild(form);
    panel.appendChild(callout);
  }
  const log = node('div', 'atk-entries');
  if (!entries.length) {
    log.appendChild(node('p', 'atk-muted', step.visits || step.status === 'active'
      ? 'No activity recorded for this step.'
      : 'This step has not started yet.'));
  }
  for (const entry of entries) log.appendChild(renderEntry(entry));
  panel.appendChild(log);
  return panel;
}

function renderDetail() {
  const pane = root.querySelector('[data-pane="detail"]');
  const previousFlow = pane.querySelector('.atk-flow');
  const previousScroll = previousFlow ? previousFlow.scrollLeft : 0;
  pane.replaceChildren();
  const ticket = selectedTicket();

  const bar = node('div', 'atk-detail-bar');
  const back = node('button', 'atk-btn atk-btn--ghost');
  back.type = 'button';
  back.append(icon('back'), node('span', '', 'All tickets'));
  back.addEventListener('click', () => {
    state.selectedId = '';
    pane.replaceChildren();
    setView('tickets');
  });
  bar.appendChild(back);
  pane.appendChild(bar);

  if (!ticket) {
    const empty = node('div', 'atk-empty');
    empty.appendChild(node('strong', '', 'This ticket is no longer available.'));
    empty.appendChild(node('span', '', 'It may have been removed or filtered out.'));
    pane.appendChild(empty);
    return;
  }

  pane.style.setProperty('--bot', botColor(ticket.id));
  const { steps, current } = computeSteps(ticket);
  const selectedIndex = state.selectedStep === null

    ? current
    : Math.min(state.selectedStep, steps.length - 1);

  const header = node('div', 'atk-detail-head');
  header.dataset.category = categoryOf(ticket.state);
  const titleRow = node('div', 'atk-detail-title');
  const idWrap = node('div', 'atk-detail-id');
  const idText = node('div', 'atk-detail-idtext');
  idText.append(
    node('h2', '', ticket.title || ticket.repoName || 'Automation ticket'),
    agentStatusEl(ticket),
  );
  idWrap.append(createBot(ticket.id, botMood(ticket.state), 64), idText);
  titleRow.append(idWrap, pill(ticket));
  header.appendChild(titleRow);
  const chips = node('div', 'atk-meta');
  const metaItems = [
    ticket.repoName,
    ticket.accountId,
    'round ' + ticket.round,
    ticket.createdAt ? 'created ' + new Date(ticket.createdAt).toLocaleString() : '',
    'total ' + fmtDuration((ticket.updatedAt || Date.now()) - (ticket.createdAt || Date.now())),
  ].filter(Boolean);
  for (const item of metaItems) chips.appendChild(node('span', 'atk-meta-chip', item));
  header.appendChild(chips);
  if (ticket.repoPath) header.appendChild(node('p', 'atk-path', ticket.repoPath));
  const actions = node('div', 'atk-detail-actions');
  ticketActions(ticket, actions, false);
  header.appendChild(actions);
  pane.appendChild(header);

  if (ticket.error) {

    const err = node('div', 'atk-callout atk-callout--danger');
    err.appendChild(node('strong', '', 'Something went wrong'));
    err.appendChild(node('span', '', ticket.error));
    pane.appendChild(err);
  }
  if (ticket.failedFiles && ticket.failedFiles.length) {
    const failures = node('div', 'atk-callout atk-callout--danger');
    failures.appendChild(node('strong', '', 'Files not applied'));
    for (const file of ticket.failedFiles) failures.appendChild(node('code', '', file.path + ' - ' + file.reason));
    pane.appendChild(failures);
  }

  const flowCard = node('section', 'atk-card atk-flow-card');
  const flowHead = node('div', 'atk-flow-head');
  flowHead.appendChild(node('h3', '', 'Progress'));
  flowHead.appendChild(node('span', 'atk-flow-summary',
    'Step ' + (current + 1) + ' of ' + steps.length + ' \u00b7 ' + steps[current].def.label));
  const legend = node('div', 'atk-legend');
  for (const [status, label] of [['done', 'Done'], ['active', 'Working'], ['waiting', 'Needs you'], ['failed', 'Failed'], ['pending', 'Pending']]) {
    const entry = node('span', 'atk-legend-item');
    const dot = node('i', 'atk-legend-dot');
    dot.dataset.status = status;
    entry.append(dot, document.createTextNode(label));
    legend.appendChild(entry);
  }
  flowHead.appendChild(legend);
  flowCard.appendChild(flowHead);
  const flow = renderFlow(ticket, steps, selectedIndex);
  flowCard.appendChild(flow);
  pane.appendChild(flowCard);

  const allEntries = ticketTimeline(ticket);

  if (selectedIndex >= 0) {
    const step = steps[selectedIndex];
    pane.appendChild(renderStepPanel(ticket, step, entriesForStep(allEntries, step)));
  }

  const history = node('details', 'atk-card atk-history-card');
  history.open = Number(ticket.round) > 1;
  history.appendChild(node('summary', '', 'Full timeline across all rounds (' + allEntries.length + ' events)'));
  let historyRendered = false;
  const renderHistory = () => {
    if (historyRendered) return;
    historyRendered = true;
    const entries = node('div', 'atk-entries');
    for (const entry of allEntries) entries.appendChild(renderEntry(entry));
    history.appendChild(entries);
  };
  history.addEventListener('toggle', () => {
    if (history.open) renderHistory();
  });
  if (history.open) renderHistory();
  pane.appendChild(history);

  if (ticket.prompt) {
    const task = node('details', 'atk-card atk-task');
    task.appendChild(node('summary', '', 'Task prompt'));
    task.appendChild(node('pre', 'atk-entry-text', ticket.prompt));
    pane.appendChild(task);
  }

  const progress = [ticket.round, steps.length, current, steps[current].status].join('|');
  const fresh = !previousFlow || previousFlow.dataset.ticketId !== String(ticket.id);
  const follow = fresh

    || previousFlow.dataset.progress !== progress
    || previousFlow.dataset.follow !== 'false';
  flow.dataset.ticketId = String(ticket.id);
  flow.dataset.progress = progress;
  flow.dataset.follow = String(follow);

  const stopFollowing = () => {
    flow.dataset.follow = 'false';
  };
  flow.addEventListener('pointerdown', stopFollowing);
  flow.addEventListener('wheel', (event) => {
    if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) stopFollowing();
  }, { passive: true });
  flow.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') stopFollowing();
  });

  if (!fresh) flow.scrollLeft = previousScroll;
  if (!follow) return;
  const target = flow.querySelector('.atk-step-item[data-index="' + current + '"]');
  if (!target) return;
  flow.scrollTo({
    left: Math.max(0, target.offsetLeft - flow.clientWidth / 2 + target.offsetWidth / 2),
    behavior: fresh ? 'auto' : 'smooth',
  });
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
    if (state.selectedId === ticket.id) {
      state.selectedId = '';
      setView('tickets');
    } else {
      renderAll();
    }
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
    setReviewCount(state.reviewCount);
    state.repos = repos.repos || [];
    state.accounts = accounts.accounts || [];
    renderSelects();
    renderAll();
    notice(accounts.ok ? '' : 'Researcher unavailable: ' + accounts.error, !accounts.ok);
  } finally {
    state.busy = false;
  }
}

function bindTicketEvents() {
  if (ticketListenerBound) return;
  ticketListenerBound = true;
  onTicketEvent((ticket) => {
    if (!root || state.deleted.has(ticket.id)) return;
    const repoFilter = root.querySelector('[name="filterRepo"]').value;
    const matches = !repoFilter || ticket.repoPath === repoFilter;
    const index = state.tickets.findIndex((item) => item.id === ticket.id);
    if (!matches && index >= 0) state.tickets.splice(index, 1);
    else if (matches && index < 0) state.tickets.unshift(ticket);
    else if (matches) state.tickets[index] = ticket;
    renderAll();
    api().list({ state: 'awaiting_human_review' }).then((result) => {
      if (!result || !result.ok || !root) return;
      state.reviewCount = (result.tickets || []).filter((item) => !item.reviewAcked).length;
      setReviewCount(state.reviewCount);
      renderAll();
    }).catch((err) => notice(err.message, true));
  });
}

export function render(container, focusTicketId) {
  root = container;
  root.innerHTML = automationTemplate();
  firstLoad = false;
  state.selectedId = focusTicketId || '';
  state.selectedStep = null;
  state.listView = 'tickets';
  state.filter = 'all';
  state.query = '';

  root.querySelector('[data-action="cancel-remove"]').addEventListener('click', () => finishRemoveDialog(false));
  root.querySelector('[data-action="confirm-remove"]').addEventListener('click', () => finishRemoveDialog(true));
  root.querySelector('[data-remove-dialog]').addEventListener('click', (event) => {
    if (event.target === event.currentTarget) finishRemoveDialog(false);
  });
  for (const tab of root.querySelectorAll('[data-view]')) {
    tab.addEventListener('click', () => {
      state.selectedId = '';
      state.listView = tab.dataset.view;
      setView(tab.dataset.view);
    });
  }
  root.querySelector('[data-action="new-ticket"]').addEventListener('click', openNewTicketModal);
  root.querySelector('[data-action="prompts"]').addEventListener('click', () => {
    openPromptStation().catch((err) => notice(err.message, true));
  });
  root.querySelector('[data-action="refresh"]').addEventListener('click', () => {
    refresh().catch((err) => notice(err.message, true));
  });
  root.querySelector('[name="filterRepo"]').addEventListener('change', () => {
    refresh().catch((err) => notice(err.message, true));
  });
  root.querySelector('[name="query"]').addEventListener('input', (event) => {
    state.query = event.target.value;
    renderList();
  });
  bindTicketEvents();
  setView(focusTicketId ? 'detail' : 'tickets');
  return refresh();
}

export function setFocusedTicket(ticketId) {
  if (!root || !ticketId) return;
  openDetail(ticketId);
}