import { computeSteps, categoryOf, stateLabel, timeAgo, STEPS } from '../../automationTool/flow.js';
import { botColor, botMood, agentLine } from '../../automationTool/pixelBot.js';

const MAX_CARDS = 30;

const FILTERS = [
  { key: 'active', label: 'Running', color: '#60a5fa' },
  { key: 'review', label: 'Needs review', color: '#fbbf24' },
  { key: 'failed', label: 'Failed', color: '#f87171' },
  { key: 'done', label: 'Done', color: '#34d399' },
];

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export async function loadAutomationTickets() {
  const api = window.electronAPI && window.electronAPI.automationTickets;
  if (!api) throw new Error('Automation is not available. Fully restart the app.');
  const result = await api.list({});
  if (!result || !result.ok) throw new Error((result && result.error) || 'Could not load automation tickets.');
  return result.tickets || [];
}

function progressOf(ticket) {
  if (ticket.state === 'done') return { label: 'Done', pct: 100 };
  const { steps, current } = computeSteps(ticket);
  const def = steps[current].def;
  const at = STEPS.findIndex((step) => step.key === def.key);
  return { label: def.label, pct: Math.round(((at + 1) / STEPS.length) * 100) };
}

function ticketCard(ticket, filter) {
  const progress = progressOf(ticket);
  const id = esc(ticket.id);
  const title = esc(ticket.title || ticket.repoName || 'Automation ticket');
  const meta = [ticket.repoName, progress.label, timeAgo(ticket.updatedAt)].filter(Boolean).join(' \u00b7 ');
  return '<div class="ide-hd-card ide-hd-auto" data-id="' + id + '" data-act="auto-view" style="--bot:' + botColor(ticket.id) + '">' +
    '<div class="ide-hd-card-top">' +
      '<span class="ide-hd-bot" data-bot="' + id + '" data-mood="' + botMood(ticket.state) + '"></span>' +
      '<div class="ide-hd-info">' +
        '<div class="ide-hd-name" title="' + title + '">' + title + '</div>' +
        '<div class="ide-hd-agent">' + esc(agentLine(ticket)) + '</div>' +
      '</div>' +
      '<span class="ide-hd-pill" style="--chip:' + filter.color + '">' + esc(stateLabel(ticket.state)) + '</span>' +
    '</div>' +
    '<div class="ide-hd-bar"><div class="ide-hd-bar-fill" style="width:' + progress.pct + '%"></div></div>' +
    '<div class="ide-hd-auto-foot">' +
      '<span class="ide-hd-auto-meta">' + esc(meta) + '</span>' +
      '<button type="button" class="ide-hd-view" data-act="auto-view" title="Open this ticket in the Automation page">View</button>' +
    '</div>' +
  '</div>';
}

export function automationViewHtml(tickets, selected) {
  const filter = FILTERS.find((item) => item.key === selected) || FILTERS[0];
  let chips = '';
  for (const item of FILTERS) {
    const count = tickets.filter((ticket) => categoryOf(ticket.state) === item.key).length;
    chips += '<button type="button" class="ide-hd-chip' + (item.key === filter.key ? ' on' : '') + '" data-act="auto-chip" data-status="' + item.key + '" style="--chip:' + item.color + '">' +
      esc(item.label) + '<span class="ide-hd-chip-count">' + count + '</span></button>';
  }
  const cards = tickets
    .filter((ticket) => categoryOf(ticket.state) === filter.key)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CARDS)
    .map((ticket) => ticketCard(ticket, filter))
    .join('');
  const empty = filter.key === 'active' ? 'No automation is running.' : 'Nothing in ' + filter.label + '.';
  return {
    list: cards || '<div class="ide-hd-empty">' + esc(empty) + '</div>',
    chips,
  };
}