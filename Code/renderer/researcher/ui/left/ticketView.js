import { api, node, button, createImageInput } from './ticketShared.js';
import { stepIndexOf } from '../../../automationTool/flow.js';
import { createTicketProgress } from './ticketProgress.js';

const drafts = new Map();

function draftFor(id) {
  if (!drafts.has(id)) drafts.set(id, { text: '', images: [], mode: 'followup', asking: false, answer: '' });
  return drafts.get(id);
}

export function createTicketView(onClose, onChange) {
  let ticket = null;
  let busy = false;

  const draft = () => draftFor(ticket ? ticket.id : '');

  const root = node('div', 'rs-compose rs-hidden');
  const head = node('div', 'rs-view-head');
  const title = node('div', 'rs-view-title');
  const message = node('div', 'rs-tickets-note');
  const note = node('div', 'rs-tickets-note');
  const answer = node('div', 'rs-answer rs-hidden');
  const progress = createTicketProgress();
  const follow = node('textarea', 'rs-textarea rs-follow');
  follow.addEventListener('input', () => {
    draft().text = follow.value;
  });
  const imageInput = createImageInput(follow, () => draft().images);

  function say(text, error = false) {
    note.textContent = text;
    note.dataset.error = String(error);
  }

  function showMode() {
    const current = draft();
    const asking = current.mode === 'question';
    followMode.setAttribute('aria-pressed', String(!asking));
    questionMode.setAttribute('aria-pressed', String(asking));
    follow.placeholder = asking
      ? 'Ask a question. No code is applied...'
      : 'Type a follow-up for this ticket...';
    send.textContent = current.asking ? 'Waiting for the answer...' : (asking ? 'Send question' : 'Send follow-up');
    send.disabled = current.asking;
    answer.textContent = current.answer;
    answer.classList.toggle('rs-hidden', !current.answer);
  }

  function setMode(mode) {
    draft().mode = mode;
    showMode();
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

  function clearBox(id, text) {
    const current = draftFor(id);
    current.text = '';
    current.images.length = 0;
    if (ticket && ticket.id === id) {
      follow.value = '';
      imageInput.refresh();
      say(text);
    }
  }

  async function ask() {
    const id = ticket.id;
    const current = draft();
    const text = current.text.trim();
    if (current.asking) return;
    if (!text) {
      say('Type a question first.', true);
      return;
    }
    const images = current.images.slice();
    current.asking = true;
    current.answer = '';
    clearBox(id, 'Question sent.');
    showMode();
    try {
      const result = await window.electronAPI.researcher.askQuestion(id, text, images);
      if (!result.success) throw new Error(result.error);
      current.answer = 'Q: ' + text + '\n\n' + result.answer;
      if (ticket && ticket.id === id) say('');
    } catch (err) {
      current.text = text;
      current.images.push(...images);
      if (ticket && ticket.id === id) {
        follow.value = text;
        imageInput.refresh();
        say(err.message, true);
      }
    } finally {
      current.asking = false;
      if (ticket) showMode();
      onChange();
    }
  }

  const sendFollowup = () => run(async () => {
    const id = ticket.id;
    const current = draft();
    const text = current.text.trim();
    if (!text) throw new Error('Type a follow-up first.');
    check(await api().sendFollowup(id, text, current.images), 'Could not send the follow-up');
    current.answer = '';
    clearBox(id, 'Follow-up sent.');
    if (ticket) showMode();
  });

  const followMode = button('Follow-up', () => setMode('followup'));
  const questionMode = button('Question', () => setMode('question'));
  const send = button('Send follow-up', () => (draft().mode === 'question' ? ask() : sendFollowup()), 'primary');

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

  const modes = node('div', 'rs-mode');
  modes.append(followMode, questionMode);
  const form = node('div', 'rs-view-form');
  form.append(modes, follow, imageInput.root, send);
  const actions = node('div', 'rs-view-actions');
  actions.append(changes, reviewed, revert, cancel);
  head.append(title, close);
  root.append(head, progress.root, answer, message, actions, form, note);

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
    showMode();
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