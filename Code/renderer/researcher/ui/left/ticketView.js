import { api, node, button, ticketCard, createImageInput } from './ticketShared.js';
import { stepIndexOf } from '../../../automationTool/flow.js';
import { createTicketProgress } from './ticketProgress.js';

const drafts = new Map();

export function createTicketView(onClose, onChange) {
  let ticket = null;
  let busy = false;

  const draft = () => {
    const id = ticket ? ticket.id : '';
    if (!drafts.has(id)) drafts.set(id, { text: '', images: [] });
    return drafts.get(id);
  };

  const root = node('div', 'rs-compose rs-hidden');
  const head = node('div', 'rs-view-head');
  const title = node('div', 'rs-view-title');
  const message = node('div', 'rs-tickets-note');
  const note = node('div', 'rs-tickets-note');
  const progress = createTicketProgress();
  const follow = node('textarea', 'rs-textarea rs-follow');
  follow.placeholder = 'Type a follow-up for this ticket...';
  follow.addEventListener('input', () => {
    draft().text = follow.value;
  });
  const imageInput = createImageInput(follow, () => draft().images);

  function say(text, error = false) {
    note.textContent = text;
    note.dataset.error = String(error);
  }

  async function run(action) {
    if (busy) return;
    busy = true;
    say('Working...');
    try {
      await action();
    } catch (err) {
      say(err.message, true);
    } finally {
      busy = false;
      onChange();
    }
  }

  function check(result, fallback) {
    if (!result || !result.ok) throw new Error((result && result.error) || fallback);
  }

  const send = button('Send follow-up', () => run(async () => {
    const id = ticket.id;
    const current = draft();
    const text = current.text.trim();
    if (!text) throw new Error('Type a follow-up first.');
    check(await api().sendFollowup(id, text, current.images), 'Could not send the follow-up');
    drafts.delete(id);
    if (ticket && ticket.id === id) {
      follow.value = '';
      imageInput.refresh();
      say('Follow-up sent.');
    }
  }), 'primary');

  const changes = button('Review changes', () => run(async () => {
    const target = ticket;
    const researcher = await import('../../../researcherUI.js');
    researcher.close();
    check(await api().openFlowTool(target.repoPath, target.historyId), 'Could not open the changes');
    say('');
  }), 'secondary');

  const reviewed = button('Mark reviewed', () => run(async () => {
    check(await api().markReviewed(ticket.id), 'Could not mark the ticket reviewed');
    say('');
  }));

  const revert = button('Revert', () => run(async () => {
    const id = ticket.id;
    say('');
    if (!window.confirm('Revert files applied by this ticket?')) return;
    let result = await api().revert(id);
    if (result && result.needsForce) {
      if (!window.confirm('Some files changed since they were applied. Force the revert?')) return;
      result = await api().revert(id, { force: true });
    }
    check(result, 'Revert failed');
  }), 'danger');

  const cancel = button('Cancel ticket', () => run(async () => {
    check(await api().cancel(ticket.id), 'Could not cancel the ticket');
    say('');
  }), 'danger');

  const close = button('Close', () => {
    ticket = null;
    progress.reset();
    root.classList.add('rs-hidden');
    onClose();
  });

  const form = node('div', 'rs-view-form');
  form.append(follow, imageInput.root, send);
  const actions = node('div', 'rs-view-actions');
  actions.append(changes, reviewed, revert, cancel);
  head.append(title, close);
  root.append(head, progress.root, message, actions, form, note);

  function update(next) {
    ticket = next;
    const review = ticket.state === 'awaiting_human_review';
    const running = !review && ticket.state !== 'done' && stepIndexOf(ticket.state) >= 0;
    title.textContent = ticket.title || ticket.repoName;
    title.title = ticket.title || '';
    let text = 'This ticket has ended.';
    if (review) text = '';
    else if (running) text = 'AI is working. You can reply when it needs review.';
    message.textContent = [text, ticket.error].filter(Boolean).join(' ');
    form.classList.toggle('rs-hidden', !review);
    changes.classList.toggle('rs-hidden', !review || !ticket.historyId);
    revert.classList.toggle('rs-hidden', !review || !ticket.historyId);
    reviewed.classList.toggle('rs-hidden', !review);
    cancel.classList.toggle('rs-hidden', !running && !review);
    progress.render(ticket);
  }

  function open(next) {
    ticket = next;
    follow.value = draft().text;
    imageInput.refresh();
    say('');
    progress.reset();
    root.classList.remove('rs-hidden');
    update(next);
  }

  return {
    root,
    open,
    update,
    close: () => close.click(),
    selectedId: () => (ticket ? ticket.id : ''),
  };
}