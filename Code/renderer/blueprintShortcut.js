import { closeAllPanels } from './app_manager/toolsManager.js';
import { getFeatures } from './featureManager.js';

let _busy = false;

async function toggleBlueprint() {
  if (_busy) return;
  _busy = true;
  try {
    const mod = await import('./blueprintLibrary.js');
    if (mod.isOpen()) {
      mod.close();
      return;
    }
    closeAllPanels();
    await mod.open();
  } catch (err) {
    console.error('[Blueprint] Shortcut:', err);
  } finally {
    _busy = false;
  }
}

function isTyping() {
  const el = document.activeElement;
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (el.isContentEditable) return true;
  return el.getAttribute('contenteditable') === 'true';
}

window.addEventListener('keydown', (e) => {
  const isDot = e.key === '.' || e.code === 'Period';
  if (!isDot) return;
  if (e.ctrlKey || e.altKey || e.shiftKey || e.metaKey) return;
  if (e.repeat) return;
  if (document.body.classList.contains('ide-mode')) return;
  if (isTyping()) return;
  try {
    if (getFeatures().blueprintLibraryTool === false) return;
  } catch (_) {}
  e.preventDefault();
  e.stopImmediatePropagation();
  toggleBlueprint();
}, true);