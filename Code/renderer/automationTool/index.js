import { createAutomationTicketsPanel } from '../app_manager/panels/panelFactory.js';
import { render, refresh, setFocusedTicket } from './ui.js';

let panel = null;
let container = null;

function ensurePanel() {
  if (panel) return;
  const made = createAutomationTicketsPanel();
  panel = made.panel;
  container = made.container;
  container.addEventListener('click', (event) => {
    if (event.target.closest('[data-action="close-panel"]')) close();
  });
}

export async function open(focusTicketId) {
  ensurePanel();
  panel.classList.add('open');
  await render(container, focusTicketId);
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
