'use strict';

const { ipcMain } = require('electron');
const service = require('../services/projectReady');

function register({ app }) {
  ipcMain.handle('projectReady:scan', (_event, repo) => service.scan(repo));
  ipcMain.handle('projectReady:cancel', (_event, repo) => service.cancel(repo));
  ipcMain.handle('projectReady:run', (event, repo, options) => {
    const emit = (payload) => {
      if (!event.sender.isDestroyed()) event.sender.send('projectReady:event', payload);
    };
    const rels = options && Array.isArray(options.rels) ? options.rels : [];
    service.run(repo, rels, !!(options && options.clean), emit).catch((e) => console.error('[ProjectReady]', e.message));
  });
  app.on('before-quit', () => service.cancelAll());
  app.on('quit', () => service.cancelAll());
}

module.exports = { register };