import { openModal } from '../utils/uiModal.js';
import { promptStationTemplate } from './template.js';

let stationModal = null;

function api() {
  return window.electronAPI.automationTickets;
}

function node(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

export async function openPromptStation() {
  if (stationModal) return;
  const loaded = await api().getPrompts();
  if (!loaded || !loaded.ok || !Array.isArray(loaded.providers) || !loaded.providers.length) {
    throw new Error((loaded && loaded.error) || 'Could not load prompt templates');
  }
  if (stationModal) return;

  const drafts = new Map();
  for (const provider of loaded.providers) {
    drafts.set(provider.id, {
      label: provider.label,
      template: provider.template,
      saved: provider.template,
    });
  }
  let currentId = loaded.providers[0].id;

  async function submitStation() {
    for (const [id, draft] of drafts) {
      if (draft.template === draft.saved) continue;
      const result = await api().savePrompt(id, draft.template);
      if (!result || !result.ok) {
        throw new Error(draft.label + ': ' + ((result && result.error) || 'could not save the template'));
      }
      draft.saved = draft.template;
    }
  }

  stationModal = openModal({
    title: 'Prompt station',
    bodyHtml: promptStationTemplate(),
    submitText: 'Save templates',
    onClose: () => {
      stationModal = null;
    },
    onMount: (modal) => {
      const el = modal.el;
      el.style.zIndex = '10001';
      const select = el.querySelector('[name="provider"]');
      const area = el.querySelector('[name="template"]');
      const note = el.querySelector('[data-prompt-note]');
      const legend = el.querySelector('[data-placeholders]');
      const resetButton = el.querySelector('[data-prompt-reset]');

      for (const [id, draft] of drafts) {
        const option = node('option', '', draft.label);
        option.value = id;
        select.appendChild(option);
      }

      for (const placeholder of loaded.placeholders || []) {
        const line = node('div');
        line.append(node('code', '', '{{' + placeholder.name + '}}'), document.createTextNode(' - ' + placeholder.description));
        legend.appendChild(line);
      }

      const show = (id) => {
        currentId = id;
        select.value = id;
        area.value = drafts.get(id).template;
        note.textContent = '';
      };

      select.addEventListener('change', () => show(select.value));
      area.addEventListener('input', () => {
        drafts.get(currentId).template = area.value;
        note.textContent = '';
      });
      resetButton.addEventListener('click', async () => {
        if (!window.confirm('Reset this template to the built-in default?')) return;
        try {
          const result = await api().resetPrompt(currentId);
          if (!result || !result.ok) throw new Error((result && result.error) || 'Reset failed');
          const draft = drafts.get(currentId);
          draft.template = result.template;
          draft.saved = result.template;
          area.value = result.template;
          note.textContent = 'Reset to default.';
        } catch (err) {
          note.textContent = err.message;
        }
      });

      show(currentId);
    },
    onSubmit: submitStation,
  });
}