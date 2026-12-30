'use strict';

const { ipcMain } = require('electron');
const service = require('../services/projectReady');

function register({ app }) {
  ipcMain.handle('projectReady:scan', (_event, repo) => service.scan(repo));
  ipcMain.handle('projectReady:cancel', (_event, repo) => service.cancel(repo));
  ipcMain.handle('projectReady:run', (event, repo, rels) => {
    const emit = (payload) => {
      if (!event.sender.isDestroyed()) event.sender.send('projectReady:event', payload);
    };
    service.run(repo, Array.isArray(rels) ? rels : [], emit).catch((e) => console.error('[ProjectReady]', e.message));
  });
  app.on('before-quit', () => service.cancelAll());
  app.on('quit', () => service.cancelAll());
}

module.exports = { register };