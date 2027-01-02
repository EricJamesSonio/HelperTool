import { STEPS, stepIndexOf, stateLabel } from '../../../automationTool/flow.js';

export const api = () => window.electronAPI.automationTickets;

export function node(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text) el.textContent = text;
  return el;
}

export function button(text, action, variant = '') {
  const el = node('button', 'rs-btn' + (variant ? ' rs-btn-' + variant : ''), text);
  el.type = 'button';
  el.addEventListener('click', action);
  return el;
}

export function ticketCard(ticket, onClick) {
  const index = stepIndexOf(ticket.state);
  const el = node('button', 'rs-ticket');
  el.type = 'button';
  el.dataset.state = ticket.state;
  el.title = ticket.error || ticket.title;
  const label = index >= 0 ? STEPS[index].label + ' \u00b7 ' + (index + 1) + '/' + STEPS.length : stateLabel(ticket.state);
  const bar = node('span', 'rs-ticket-bar');
  const fill = node('span', 'rs-ticket-fill');
  fill.style.width = (index >= 0 ? Math.round(((index + 1) / STEPS.length) * 100) : 100) + '%';
  bar.appendChild(fill);
  el.append(
    node('span', 'rs-ticket-title', ticket.title || ticket.repoName),
    node('span', 'rs-ticket-step', ticket.repoName + ' \u00b7 ' + label),
    bar
  );
  if (onClick) el.addEventListener('click', onClick);
  return el;
}

export function createImageInput(textarea, getBag) {
  const input = node('input', 'rs-hidden');
  input.type = 'file';
  input.accept = 'image/png,image/jpeg,image/gif,image/webp';
  input.multiple = true;
  const add = button('Add image', () => input.click());
  const clear = button('', () => {
    getBag().length = 0;
    refresh();
  });
  const root = node('div', 'rs-images');
  root.append(add, clear, input);

  function refresh() {
    const count = getBag().length;
    clear.textContent = count + ' image(s) - remove';
    clear.classList.toggle('rs-hidden', !count);
  }

  function read(files) {
    const bag = getBag();
    for (const file of files) {
      const reader = new FileReader();
      reader.onload = () => {
        bag.push({
          name: 'image-' + Date.now() + '-' + bag.length + '.' + file.type.split('/')[1],
          mimeType: file.type,
          size: file.size,
          dataBase64: String(reader.result).split(',')[1],
        });
        refresh();
      };
      reader.readAsDataURL(file);
    }
  }

  input.addEventListener('change', () => {
    read(Array.from(input.files || []));
    input.value = '';
  });
  textarea.addEventListener('paste', (event) => {
    const files = Array.from((event.clipboardData && event.clipboardData.items) || [])
      .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
      .map((item) => item.getAsFile())
      .filter(Boolean);
    if (!files.length) return;
    event.preventDefault();
    read(files);
  });
  refresh();
  return { root, refresh };
}