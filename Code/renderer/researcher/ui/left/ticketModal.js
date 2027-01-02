import { node, button, ticketCard } from './ticketShared.js';

let overlay = null;
let list = null;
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

export function renderTicketModal(tickets) {
  if (!overlay) return;
  if (!tickets.length) {
    list.replaceChildren(node('div', 'rs-tickets-note', 'No running or review tickets.'));
    return;
  }
  list.replaceChildren(...tickets.map((ticket) => ticketCard(ticket, () => {
    const pick = onPick;
    closeTicketModal().then(() => pick(ticket));
  })));
}

export function openTicketModal(tickets, pick) {
  closeTicketModal();
  onPick = pick;
  window.electronAPI.researcher.hideBrowserView();
  overlay = node('div', 'rs-picker-overlay');
  const box = node('div', 'rs-picker rs-modal');
  list = node('div', 'rs-tickets-list');
  box.append(node('div', 'rs-picker-heading', 'Running and review tickets'), list, button('Close', closeTicketModal));
  overlay.appendChild(box);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) closeTicketModal();
  });
  document.addEventListener('keydown', onKey, true);
  document.getElementById('rsPanel').appendChild(overlay);
  renderTicketModal(tickets);
}