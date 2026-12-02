'use strict';

const { ipcMain } = require('electron');
const crypto = require('crypto');
const bridgeClient = require('../utils/bridgeClient');
const flowHistory = require('../utils/flowHistory');
const ticketStore = require('../utils/ticketStore');
const { buildAutomationPrompt } = require('../utils/automationPrompt');

const TERMINAL_TICKET_STATES = new Set(['done', 'failed', 'cancelled']);

function register({ app, config, getMainWindow, send, automationHandler }) {
  ticketStore.init(app);
  flowHistory.init(app);
  const publish = (ticketId) => {
    const ticket = ticketStore.get(ticketId);
    if (ticket && typeof send === 'function') send('automation:ticket', ticket);
    return ticket;
  };

  ipcMain.handle('automationTickets:list', (_event, filter) => ({
    ok: true,
    tickets: ticketStore.list(filter || {}),
  }));

  ipcMain.handle('automationTickets:getAccounts', async () => {
    try {
      return { ok: true, accounts: await bridgeClient.get('/accounts') };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('automationTickets:getRepos', () => {
    const cfg = config.readConfig() || {};
    const projects = cfg.projects && typeof cfg.projects === 'object' ? cfg.projects : {};
    return {
      ok: true,
      repos: Object.keys(projects).map((repoPath) => ({
        path: repoPath,
        name: require('path').basename(repoPath),
        active: cfg.activeProject === repoPath,
      })),
    };
  });

  ipcMain.handle('automationTickets:create', async (_event, input) => {
    let ticket;
    try {
      ticket = ticketStore.create(input || {});
      ticketStore.transition(ticket.id, 'draft', 'queued', 'submitted');
      publish(ticket.id);
      const prompt = await buildAutomationPrompt(ticket);
      const result = await bridgeClient.post('/jobs', {
        ticketId: ticket.id,
        repoPath: ticket.repoPath,
        repoName: ticket.repoName,
        prompt,
        accountId: ticket.accountId,
      });
      if (!result || result.ok !== true) {
        throw new Error((result && result.reason) || 'researcher_rejected_job');
      }
      ticketStore.addTimeline(ticket.id, {
        kind: 'outbound',
        title: 'Initial prompt sent to browser',
        text: prompt,
      });
      return { ok: true, ticket: publish(ticket.id) };
    } catch (err) {
      if (ticket) {
        const current = ticketStore.get(ticket.id);
        if (current && current.state !== 'failed') {
          ticketStore.transition(ticket.id, current.state, 'failed', err.message);
          ticketStore.update(ticket.id, { error: err.message });
          ticketStore.log(ticket.id, 'error', 'Could not start researcher job: ' + err.message);
          publish(ticket.id);
        }
      }
      return { ok: false, error: err.message, ticket: ticket ? ticketStore.get(ticket.id) : null };
    }
  });

  ipcMain.handle('automationTickets:cancel', async (_event, ticketId) => {
    const ticket = ticketStore.get(ticketId);
    if (!ticket) return { ok: false, error: 'ticket_not_found' };
    try {
      const result = await bridgeClient.post('/jobs/' + encodeURIComponent(ticket.id) + '/cancel');
      if (!result || result.ok !== true) {
        ticketStore.transition(ticket.id, ticket.state, 'cancelled', 'cancelled locally; researcher job was already closed');
      }
    } catch (err) {
      ticketStore.transition(ticket.id, ticket.state, 'cancelled', 'cancelled locally; researcher unreachable');
      ticketStore.log(ticket.id, 'warn', 'Researcher cancel failed: ' + err.message);
    }
    return { ok: true, ticket: publish(ticket.id) };
  });

  ipcMain.handle('automationTickets:delete', async (_event, ticketId) => {
    const ticket = ticketStore.get(ticketId);
    if (!ticket) return { ok: false, error: 'ticket_not_found' };
    if (!TERMINAL_TICKET_STATES.has(ticket.state)) {
      try {
        await bridgeClient.post('/jobs/' + encodeURIComponent(ticket.id) + '/cancel');
      } catch (err) {
        return { ok: false, error: 'Could not cancel the running ticket: ' + err.message };
      }
    }
    if (!ticketStore.remove(ticket.id)) return { ok: false, error: 'ticket_delete_failed' };
    return { ok: true, deletedId: ticket.id };
  });

  const closeResearcherJob = async (ticket) => {
    try {
      await bridgeClient.post('/jobs/' + encodeURIComponent(ticket.id) + '/next', {
        mode: 'stop',
        commandId: crypto.randomBytes(16).toString('hex'),
      });
    } catch (err) {
      ticketStore.log(ticket.id, 'warn', 'Could not close the AI conversation: ' + err.message);
      publish(ticket.id);
    }
  };

  ipcMain.handle('automationTickets:sendFollowup', async (_event, { ticketId, text } = {}) => {
    if (!automationHandler || typeof automationHandler.sendFollowup !== 'function') {
      return { ok: false, error: 'automation_followup_unavailable' };
    }
    return automationHandler.sendFollowup(ticketId, text);
  });

  ipcMain.handle('automationTickets:markReviewed', async (_event, ticketId) => {
    if (!ticketStore.markReviewed(ticketId)) return { ok: false, error: 'ticket_not_awaiting_review' };
    const ticket = ticketStore.get(ticketId);
    await closeResearcherJob(ticket);
    return { ok: true, ticket: publish(ticketId) };
  });

  ipcMain.handle('automationTickets:revert', async (_event, { ticketId, options } = {}) => {
    const ticket = ticketStore.get(ticketId);
    if (!ticket || !ticket.historyId) return { ok: false, error: 'ticket_has_no_history' };
    const result = flowHistory.revert(ticket.repoPath, ticket.historyId, options || {});
    if (result && (result.needsForce || result.error)) return { ok: false, ...result };
    if (!result || (result.errors && result.errors.length)) {
      return { ok: false, error: 'revert_failed', result };
    }
    ticketStore.markReverted(ticketId, ticket.historyId);
    await closeResearcherJob(ticket);
    return { ok: true, ticket: publish(ticketId), result };
  });

  ipcMain.handle('automationTickets:openFlowTool', (_event, payload) => {
    const request = typeof payload === 'string' ? { repoPath: payload } : payload || {};
    if (typeof send === 'function') {
      send('automation:openFlowTool', {
        repoPath: request.repoPath,
        historyId: request.historyId,
      });
    }
    const win = typeof getMainWindow === 'function' ? getMainWindow() : null;
    if (win && !win.isDestroyed()) win.focus();
    return { ok: true };
  });
}

module.exports = { register };
