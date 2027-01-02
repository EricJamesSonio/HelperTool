import { node } from './ticketShared.js';
import { STEPS, stepIndexOf, stateLabel, timeAgo } from '../../../automationTool/flow.js';

let overlay = null;
let grid = null;
let summary = null;
let onPick = null;

function onKey(event) {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  closeTicketModal();
}

export function closeTicketModal() {
  if (!overlay) return Promise.resolve();
  overlay.remove();
  overlay = null;
  document.removeEventListener('keydown', onKey, true);
  return window.electronAPI.researcher.showBrowserView();
}

const needsReview = (ticket) => ticket.state === 'awaiting_human_review';

function statusOf(ticket) {
  if (needsReview(ticket)) return { key: 'review', label: 'Needs review' };
  if (ticket.state === 'failed') return { key: 'failed', label: 'Failed' };
  return { key: 'running', label: 'Running' };
}

function modalCard(ticket) {
  const status = statusOf(ticket);
  const index = stepIndexOf(ticket.state);
  const card = node('button', 'rs-card');
  card.type = 'button';
  card.dataset.status = status.key;
  card.title = ticket.error || ticket.title;

  const top = node('span', 'rs-card-top');
  top.append(node('span', 'rs-card-badge', status.label), node('span', 'rs-card-muted', timeAgo(ticket.updatedAt)));

  const step = index >= 0
    ? STEPS[index].label + ' \u00b7 step ' + (index + 1) + ' of ' + STEPS.length
    : stateLabel(ticket.state);
  const bar = node('span', 'rs-card-bar');
  const fill = node('span', 'rs-card-fill');
  fill.style.width = (index >= 0 ? Math.round(((index + 1) / STEPS.length) * 100) : 100) + '%';
  bar.appendChild(fill);

  card.append(
    top,
    node('span', 'rs-card-title', ticket.title || ticket.repoName),
    node('span', 'rs-card-muted rs-card-repo', ticket.repoName),
    node('span', 'rs-card-muted', step),
    bar
  );
  card.addEventListener('click', () => {
    const pick = onPick;
    closeTicketModal().then(() => pick(ticket));
  });
  return card;
}

export function renderTicketModal(tickets) {
  if (!overlay) return;
  const review = tickets.filter(needsReview);
  const others = tickets.filter((ticket) => !needsReview(ticket));
  summary.textContent = review.length + ' to review \u00b7 ' + others.length + ' other';
  if (!tickets.length) {
    grid.replaceChildren(node('div', 'rs-card-empty', 'No running or review tickets.'));
    return;
  }
  grid.replaceChildren(...review.concat(others).map(modalCard));
}

export function openTicketModal(tickets, pick) {
  closeTicketModal();
  onPick = pick;
  window.electronAPI.researcher.hideBrowserView();
  overlay = node('div', 'rs-picker-overlay');
  const box = node('div', 'rs-picker rs-modal');
  const head = node('div', 'rs-modal-head');
  const heading = node('div', 'rs-modal-heading');
  summary = node('span', 'rs-card-muted');
  heading.append(node('span', 'rs-picker-heading', 'Running and review tickets'), summary);
  const close = node('button', 'rs-modal-close', '\u00d7');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.addEventListener('click', closeTicketModal);
  head.append(heading, close);
  grid = node('div', 'rs-modal-grid');
  box.append(head, grid);
  overlay.appendChild(box);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) closeTicketModal();
  });
  document.addEventListener('keydown', onKey, true);
  document.getElementById('rsPanel').appendChild(overlay);
  renderTicketModal(tickets);
}