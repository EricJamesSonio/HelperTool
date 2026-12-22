import { createAutomationTicketsPanel } from '../app_manager/panels/panelFactory.js';
import { render, refresh, setFocusedTicket, showNewTicket } from './ui.js';
import { mountPassive } from './passive.js';

let panel = null;
let container = null;
let pendingNewTicket = false;

function ensurePanel() {
  if (panel) return;
  const made = createAutomationTicketsPanel();
  panel = made.panel;
  container = made.container;
  container.addEventListener('click', (event) => {
    if (event.target.closest('[data-action="close-panel"]')) close();
  });
}

export function requestNewTicket() {
  pendingNewTicket = true;
}

export async function open(focusTicketId) {
  ensurePanel();
  const wantsNewTicket = pendingNewTicket;
  pendingNewTicket = false;
  panel.classList.add('open');
  const rendering = render(container, focusTicketId);
  mountPassive(container).catch((err) => console.error('[Automation] Passive bar failed:', err));
  if (wantsNewTicket) showNewTicket();
  await rendering;
}


export function close() {
  if (panel) panel.classList.remove('open');
}

export function isOpen() {
  return !!(panel && panel.classList.contains('open'));
}

export function getPanel() {
  return panel;
}

export { refresh, setFocusedTicket };