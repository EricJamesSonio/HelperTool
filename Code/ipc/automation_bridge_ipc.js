'use strict';
const { ipcMain } = require('electron');
const bridgeClient = require('../utils/bridgeClient');
const config = require('../config/config');

function register() {
  // Fetches active accounts from the Researcher tool
  ipcMain.handle('automation-bridge:getAccounts', async () => {
    try {
      const accounts = await bridgeClient.get('/accounts');
      return { ok: true, accounts };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  // Starts a job on the Researcher tool
  ipcMain.handle('automation-bridge:createJob', async (event, data) => {
    try {
      const { ticketId, repoPath, repoName, prompt, accountId } = data;
      
      // Optional: Save active project so the Helper UI knows what we're working on
      const cfg = config.readConfig();
      if (cfg.activeProject !== repoPath) {
        cfg.activeProject = repoPath;
        config.writeConfig(cfg);
      }

      const result = await bridgeClient.post('/jobs', {
        ticketId, repoPath, repoName, prompt, accountId
      });
      return { ok: true, job: result };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('automation-bridge:cancelJob', async (event, ticketId) => {
    try {
      await bridgeClient.post(`/jobs/${ticketId}/cancel`);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
}

module.exports = { register };