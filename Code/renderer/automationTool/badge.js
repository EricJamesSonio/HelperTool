import { showReviewAlert } from './reviewAlert.js';
import { updateProgress, syncProgress } from './progress.js';

const TARGETS = [
  '.tools-sidebar-item[data-tool="automationTickets"] .tools-sidebar-item-icon',
  '#ideAutoBtn',
];

let count = 0;
let started = false;
let subscribed = false;
let recountTimer = null;
const ticketListeners = new Set();

function api() {
  return window.electronAPI && window.electronAPI.automationTickets;
}

function label(n) {
  return n > 99 ? '99+' : String(n);
}

export function getCount() {
  return count;
}

export function applyBadges() {
  for (const selector of TARGETS) {
    const host = document.querySelector(selector);
    if (!host) continue;
    let el = host.querySelector(':scope > .atk-notify');
    if (!count) {
      if (el) el.remove();
      continue;
    }
    if (!el) {
      el = document.createElement('span');
      el.className = 'atk-notify';
      el.setAttribute('aria-hidden', 'true');
      host.appendChild(el);
    }
    const text = label(count);
    if (el.textContent !== text) el.textContent = text;
  }
  const btn = document.getElementById('ideAutoBtn');
  if (btn) {
    const title = count ? 'Automation tickets - ' + count + ' to review' : 'Automation tickets';
    if (btn.title !== title) {
      btn.title = title;
      btn.setAttribute('aria-label', title);
    }
  }
}

export function setCount(next) {
  const n = Math.max(0, Number(next) || 0);
  if (n === count) {
    applyBadges();
    return;
  }
  count = n;
  applyBadges();
  document.dispatchEvent(new CustomEvent('automation:review-count', { detail: { count } }));
}

export async function recount() {
  const a = api();
  if (!a) return;
  try {
    const result = await a.list({ state: 'awaiting_human_review' });
    if (result && result.ok) {
      setCount((result.tickets || []).filter((ticket) => !ticket.reviewAcked).length);
    }
  } catch (err) {
    console.warn('[Automation] Could not count review tickets:', err);
  }
}

function scheduleRecount() {
  if (recountTimer) return;
  recountTimer = setTimeout(() => {
    recountTimer = null;
    recount();
  }, 150);
}

function subscribe() {
  if (subscribed) return;
  const a = api();
  if (!a || typeof a.onTicket !== 'function') return;
  subscribed = true;
  a.onTicket((ticket) => {
    showReviewAlert(ticket);
    updateProgress(ticket);
    for (const cb of ticketListeners) {
      try {
        cb(ticket);
      } catch (err) {
        console.error('[Automation] Ticket listener failed:', err);
      }
    }
    scheduleRecount();
  });
}

export function onTicketEvent(cb) {
  subscribe();
  ticketListeners.add(cb);
  return () => ticketListeners.delete(cb);
}

export function init() {
  if (started) {
    applyBadges();
    return;
  }
  started = true;
  subscribe();
  recount();
  syncProgress();
  setInterval(() => {
    recount();
    syncProgress();
  }, 30000);
  applyBadges();
}