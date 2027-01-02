import { node } from './ticketShared.js';
import { openStepModal } from './stepModal.js';
import { computeSteps, statusText, ticketTimeline, entriesForStep, fmtDuration } from '../../../automationTool/flow.js';
import { createBot, botMood, botColor, agentLine, liveStamp, startLiveTicker } from '../../../automationTool/pixelBot.js';

function stepBadge(step, index) {
  const badge = node('span', 'atk-badge', String(index + 1));
  if (step.status === 'done') badge.textContent = '\u2713';
  if (step.status === 'failed' || step.status === 'cancelled') badge.textContent = '\u00d7';
  return badge;
}

function stepFoot(step) {
  const foot = node('span', 'atk-step-foot');
  const live = step.status === 'active' || step.status === 'waiting';
  const lastWindow = step.windows[step.windows.length - 1];
  if (live && lastWindow) {
    const stamp = node('span', 'atk-step-live');
    liveStamp(stamp, lastWindow[0], step.duration - Math.max(0, lastWindow[1] - lastWindow[0]), '');
    foot.appendChild(stamp);
  } else if (step.duration > 0) {
    foot.textContent = fmtDuration(step.duration);
  }
  return foot;
}

function stepCard(ticket, step, index, total, isCurrent) {
  const card = node('button', 'atk-step');
  card.type = 'button';
  card.dataset.status = step.status;

  const head = node('div', 'atk-step-head');
  head.appendChild(stepBadge(step, index));
  if (step.def.human) head.appendChild(node('span', 'atk-human-tag', 'You'));
  if (isCurrent) head.appendChild(createBot(ticket.id, botMood(ticket.state), 30));

  const status = isCurrent && step.status !== 'done' ? agentLine(ticket) : statusText(step);
  card.append(
    head,
    node('span', 'atk-step-no', 'Step ' + (index + 1) + ' of ' + total),
    node('strong', 'atk-step-label', step.def.label),
    node('span', 'atk-step-status', status),
    stepFoot(step)
  );
  return card;
}

export function createTicketProgress() {
  const root = node('div', 'rs-flow');
  let ticket = null;
  let signature = '';
  let modal = null;
  let opened = 0;

  function fillModal(steps) {
    const step = steps[opened];
    if (modal && step) modal.fill(ticket, step, entriesForStep(ticketTimeline(ticket), step));
  }

  function show(index) {
    opened = index;
    modal = openStepModal(() => {
      modal = null;
    });
    fillModal(computeSteps(ticket).steps);
  }

  function draw(toBottom) {
    const { steps, current } = computeSteps(ticket);
    const follow = toBottom || root.scrollHeight - root.scrollTop - root.clientHeight < 40;
    const scroll = root.scrollTop;

    const items = [];
    steps.forEach((step, index) => {
      if (index > 0) {
        const link = node('span', 'rs-flow-link');
        link.dataset.status = steps[index - 1].status === 'done' ? step.status : 'pending';
        items.push(link);
      }
      const card = stepCard(ticket, step, index, steps.length, index === current);
      card.addEventListener('click', () => show(index));
      items.push(card);
    });

    root.replaceChildren(...items);
    root.scrollTop = follow ? root.scrollHeight : scroll;
    startLiveTicker(root);
    fillModal(steps);
  }

  function reset() {
    if (modal) modal.close();
    ticket = null;
    signature = '';
    root.replaceChildren();
  }

  function render(next) {
    const key = [next.id, next.state, next.updatedAt, (next.timeline || []).length].join('|');
    const changedTicket = !ticket || ticket.id !== next.id;
    if (!changedTicket && key === signature) return;
    if (changedTicket && modal) modal.close();
    ticket = next;
    signature = key;
    root.style.setProperty('--bot', botColor(ticket.id));
    draw(changedTicket);
  }

  return { root, render, reset };
}