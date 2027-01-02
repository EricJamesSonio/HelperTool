import { node } from './ticketShared.js';
import { statusText } from '../../../automationTool/flow.js';
import { botColor } from '../../../automationTool/pixelBot.js';
import { renderEntry } from '../../../automationTool/ui.js';
import { fmtDuration } from '../../../automationTool/flow.js';

export function openStepModal(onClose) {
  window.electronAPI.researcher.hideBrowserView();
  const overlay = node('div', 'rs-picker-overlay');
  const box = node('div', 'rs-picker rs-modal');
  const head = node('div', 'rs-modal-head');
  const heading = node('div', 'rs-modal-heading');
  const closeButton = node('button', 'rs-modal-close', '\u00d7');
  closeButton.type = 'button';
  closeButton.setAttribute('aria-label', 'Close');
  const body = node('div', 'rs-step-body');
  head.append(heading, closeButton);
  box.append(head, body);
  overlay.appendChild(box);

  function close() {
    if (!overlay.isConnected) return;
    overlay.remove();
    document.removeEventListener('keydown', onKey, true);
    window.electronAPI.researcher.showBrowserView();
    onClose();
  }

  function onKey(event) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  }

  function fill(ticket, step, entries) {
    overlay.style.setProperty('--bot', botColor(ticket.id));
    const chip = node('span', 'atk-status-chip', statusText(step));
    chip.dataset.status = step.status;
    heading.replaceChildren(
      node('span', 'rs-picker-heading', 'Step ' + (step.index + 1) + ' \u00b7 ' + step.def.label),
      chip
    );

    const facts = [];
    if (step.enteredAt) facts.push('Started ' + new Date(step.enteredAt).toLocaleTimeString());
    if (step.duration > 0) facts.push('Took ' + fmtDuration(step.duration));
    facts.push(entries.length + ' event' + (entries.length === 1 ? '' : 's'));

    const list = node('div', 'atk-entries');
    if (entries.length) list.append(...entries.map(renderEntry));
    else list.appendChild(node('p', 'atk-muted', 'No activity recorded for this step.'));

    const scroll = body.scrollTop;
    body.replaceChildren(
      node('p', 'atk-muted', facts.join('  \u00b7  ')),
      node('p', 'atk-step-desc', step.def.desc),
      list
    );
    body.scrollTop = scroll;
  }

  closeButton.addEventListener('click', close);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  document.addEventListener('keydown', onKey, true);
  document.getElementById('rsPanel').appendChild(overlay);

  return { fill, close };
}