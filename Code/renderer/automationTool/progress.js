import { STEPS, stepIndexOf } from './flow.js';
import { openTicket } from './reviewAlert.js';

const STACK_ID = 'atkProgress';
const SYNC_MS = 5000;

const cards = new Map();
const dismissed = new Set();
let syncTimer = null;

function node(tag, css, text) {
  const el = document.createElement(tag);
  el.style.cssText = css;
  if (text) el.textContent = text;
  return el;
}

function stack() {
  let el = document.getElementById(STACK_ID);
  if (el) return el;
  el = node('div', 'position:fixed;left:16px;bottom:16px;z-index:10050;display:flex;flex-direction:column;gap:6px;'
    + 'width:220px;max-height:40vh;overflow-y:auto');
  el.id = STACK_ID;
  el.setAttribute('role', 'status');
  document.body.appendChild(el);
  return el;
}

function isRunning(ticket) {
  return stepIndexOf(ticket.state) >= 0
    && ticket.state !== 'done'
    && ticket.state !== 'awaiting_human_review';
}

function removeCard(ticketId) {
  const card = cards.get(ticketId);
  if (!card) return;
  card.root.remove();
  cards.delete(ticketId);
  if (cards.size) return;
  document.getElementById(STACK_ID)?.remove();
  clearInterval(syncTimer);
  syncTimer = null;
}

function createCard(ticketId) {
  const root = node('div', 'flex:0 0 auto;padding:6px 8px;border-radius:8px;'
    + 'border:1px solid var(--border-default, #2a3350);background:var(--bg-elevated, #0f1929)');
  const head = node('div', 'display:flex;align-items:center;gap:6px');
  const title = node('button', 'flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;'
    + 'border:0;background:none;padding:0;text-align:left;cursor:pointer;font-size:11.5px;font-weight:700;'
    + 'color:var(--text-primary, #eef2ff)');
  title.type = 'button';
  title.addEventListener('click', () => {
    openTicket(ticketId).catch((err) => console.error('[Automation] Could not open the ticket:', err));
  });
  const hide = node('button', 'border:0;background:none;padding:0;cursor:pointer;font-size:13px;'
    + 'color:var(--text-muted, #8a93ad)', '\u00d7');
  hide.type = 'button';
  hide.setAttribute('aria-label', 'Hide progress');
  hide.addEventListener('click', () => {
    dismissed.add(ticketId);
    removeCard(ticketId);
  });
  head.append(title, hide);

  const step = node('div', 'font-size:10.5px;color:var(--text-muted, #8a93ad);margin:1px 0 4px');
  const track = node('div', 'height:3px;border-radius:2px;overflow:hidden;background:var(--bg-active, #222b45)');
  const fill = node('div', 'height:100%;background:var(--blue, #60a5fa);transition:width .3s');
  track.appendChild(fill);
  root.append(head, step, track);
  stack().appendChild(root);

  const card = { root, title, step, fill };
  cards.set(ticketId, card);
  if (!syncTimer) syncTimer = setInterval(syncProgress, SYNC_MS);
  return card;
}

export function updateProgress(ticket) {
  if (!ticket) return;
  if (!isRunning(ticket)) {
    dismissed.delete(ticket.id);
    removeCard(ticket.id);
    return;
  }
  if (dismissed.has(ticket.id)) return;

  const card = cards.get(ticket.id) || createCard(ticket.id);
  const index = stepIndexOf(ticket.state);
  const name = ticket.title || ticket.repoName || 'Ticket';
  card.title.textContent = name;
  card.title.title = [ticket.repoName, ticket.title].filter(Boolean).join(' \u00b7 ');
  card.step.textContent = STEPS[index].label + ' \u00b7 ' + (index + 1) + '/' + STEPS.length;
  card.fill.style.width = Math.round(((index + 1) / STEPS.length) * 100) + '%';
}

export async function syncProgress() {
  const api = window.electronAPI && window.electronAPI.automationTickets;
  if (!api) return;
  try {
    const result = await api.list({});
    if (!result || !result.ok) return;
    const tickets = result.tickets || [];
    const known = new Set(tickets.map((ticket) => ticket.id));
    for (const ticketId of [...cards.keys()]) {
      if (!known.has(ticketId)) removeCard(ticketId);
    }
    tickets.forEach(updateProgress);
  } catch (err) {
    console.warn('[Automation] Could not refresh ticket progress:', err);
  }
}