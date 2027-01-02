let _textarea = null;

export function initPromptEditor() {
  _textarea = document.getElementById('rsTextarea');

  import('./ticketSender.js')
    .then((m) => m.initTicketSender())
    .catch((err) => console.error('[RS] ticket sender failed to load:', err));
}

export function getTextarea() {
  return _textarea;
}