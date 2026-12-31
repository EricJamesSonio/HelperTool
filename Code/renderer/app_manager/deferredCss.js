const CORE = new Set([
  'ignore-panel.css',
  'root-jumper.css',
  'minified.css',
  'settings.css',
  'shortcuts.css',
  'session-notes.css',
  'note-mode.css',
  'file-seeder.css',
  'workspace-neat.css',
]);

for (const link of document.querySelectorAll('link[rel="stylesheet"][media="print"]')) {
  const name = (link.getAttribute('href') || '').split('/').pop();
  if (!CORE.has(name)) link.media = 'not all';
}