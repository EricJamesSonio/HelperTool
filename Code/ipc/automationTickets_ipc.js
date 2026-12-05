'use strict';

const { ipcMain } = require('electron');
const crypto = require('crypto');
const bridgeClient = require('../utils/bridgeClient');
const flowHistory = require('../utils/flowHistory');
const ticketStore = require('../utils/ticketStore');
const promptTemplates = require('../utils/promptTemplates');
const { buildAutomationPrompt } = require('../utils/automationPrompt');
const { createAutomationRecovery } = require('../utils/automationRecovery');

const TERMINAL_TICKET_STATES = new Set(['done', 'failed', 'cancelled']);
const MAX_IMAGES = 5;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const STARTUP_RECONCILE_DELAY_MS = 4000;
const jobsClient = bridgeClient.createClient({ timeoutMs: 120000, retries: 1 });

function lastUsedOf(project) {
  if (!project || !project.lastUsed) return 0;
  const time = new Date(project.lastUsed).getTime();
  return Number.isFinite(time) ? time : 0;
}

function sanitizeImages(raw) {

  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('images_invalid');
  if (raw.length > MAX_IMAGES) throw new Error('Up to ' + MAX_IMAGES + ' images per ticket.');
  return raw.map((image, index) => {
    if (!image || typeof image !== 'object') throw new Error('images_invalid');
    const mimeType = String(image.mimeType || '');

    if (!IMAGE_TYPES.has(mimeType)) throw new Error('Unsupported image type: ' + mimeType);
    const dataBase64 = String(image.dataBase64 || '');
    if (!dataBase64 || !BASE64_RE.test(dataBase64)) throw new Error('Image data is not valid.');
    const padding = dataBase64.endsWith('==') ? 2 : dataBase64.endsWith('=') ? 1 : 0;
    const size = Math.floor((dataBase64.length * 3) / 4) - padding;
    if (size > MAX_IMAGE_BYTES) throw new Error('An image is larger than 8 MB.');
    const name = String(image.name || 'image-' + (index + 1)).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
    return { name, mimeType, size, dataBase64 };
  });
}

function bridgeReason(err) {
  const body = err && err.body;
  if (body && typeof body === 'object' && typeof body.reason === 'string' && body.reason) {
    return body.reason;
  }
  return '';
}

function register({ app, config, getMainWindow, send, automationHandler }) {
  ticketStore.init(app);
  flowHistory.init(app);
  promptTemplates.init(app);
  const publish = (ticketId) => {
    const ticket = ticketStore.get(ticketId);
    if (ticket && typeof send === 'function') send('automation:ticket', ticket);
    return ticket;
  };

  const recovery = createAutomationRecovery({
    store: ticketStore,
    client: bridgeClient,
    publish,
    replay: (event) => {
      if (!automationHandler || typeof automationHandler.handleEvent !== 'function') {
        return Promise.resolve({ ok: true, ignored: true });
      }
      return automationHandler.handleEvent(event, { replay: true });
    },
  });

  const startupTimer = setTimeout(() => {
    recovery.reconcileTickets().then((summary) => {
      if (summary && summary.checked) {
        console.log('[Bridge] startup reconcile: checked=' + summary.checked
          + ' adopted=' + summary.adopted + ' failed=' + summary.failed + ' skipped=' + summary.skipped);
      }
    }).catch((err) => {
      console.error('[Bridge] startup reconcile failed:', err && err.message);
    });
  }, STARTUP_RECONCILE_DELAY_MS);
  if (startupTimer && typeof startupTimer.unref === 'function') startupTimer.unref();

  ipcMain.handle('automationTickets:reconcile', async () => {
    try {
      return { ok: true, summary: await recovery.reconcileTickets() };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'reconcile_failed' };
    }
  });

  ipcMain.handle('automationPrompts:list', () => ({
    ok: true,
    providers: promptTemplates.list(),
    placeholders: promptTemplates.PLACEHOLDERS,
  }));

  ipcMain.handle('automationPrompts:save', (_event, { id, template } = {}) => {
    try {
      promptTemplates.save(id, template);
      return { ok: true, providers: promptTemplates.list() };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('automationPrompts:reset', (_event, { id } = {}) => {
    try {
      return { ok: true, template: promptTemplates.reset(id) };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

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
    const repos = Object.keys(projects).map((repoPath) => ({
      path: repoPath,
      name: require('path').basename(repoPath),
      active: cfg.activeProject === repoPath,
      lastUsed: lastUsedOf(projects[repoPath]),
    }));
    repos.sort((a, b) => (b.lastUsed - a.lastUsed) || a.name.localeCompare(b.name));
    return { ok: true, repos };
  });

  ipcMain.handle('automationTickets:create', async (_event, input) => {
    let ticket;
    try {
      const images = sanitizeImages(input && input.images);
      const health = await recovery.ensureResearcherReady();
      if (health && health.ok === false) {
        return {
          ok: false,
          error: health.message || health.reason || 'Researcher not running',
          ticket: null,
        };
      }
      const ticketInput = Object.assign({}, input || {}, {
        images: images.map(({ name, mimeType, size }) => ({ name, mimeType, size })),
      });
      ticket = ticketStore.create(ticketInput);
      ticketStore.transition(ticket.id, 'draft', 'queued', 'submitted');
      publish(ticket.id);
      const prompt = await buildAutomationPrompt(ticket);
      let result;
      try {
        result = await jobsClient.post('/jobs', {

          ticketId: ticket.id,
          repoPath: ticket.repoPath,
          repoName: ticket.repoName,
          prompt,

          accountId: ticket.accountId,
          images,
        });
      } catch (err) {
        const reason = bridgeReason(err);
        if (reason) throw new Error(reason);
        const reconciled = await recovery.reconcileCreate(ticket.id);
        if (!reconciled.ok) {
          throw new Error(reconciled.reason === 'job_missing'
            ? 'researcher_create_not_confirmed'
            : (err && err.message) || 'researcher_unreachable');
        }
        ticketStore.log(ticket.id, 'info', 'The create response was lost; adopted the job that Researcher already started.');
        result = { ok: true, adopted: true };
      }
      if (!result || result.ok !== true) {
        throw new Error((result && result.reason) || 'researcher_rejected_job');
      }
      ticketStore.addTimeline(ticket.id, {
        kind: 'outbound',
        title: 'Initial prompt sent to browser',
        text: images.length
          ? prompt + '\n\n[Images sent: ' + images.map((image) => image.name).join(', ') + ']'
          : prompt,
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

  ipcMain.handle('automationTickets:sendFollowup', async (_event, { ticketId, text, images } = {}) => {
    if (!automationHandler || typeof automationHandler.sendFollowup !== 'function') {
      return { ok: false, error: 'automation_followup_unavailable' };
    }
    let cleanImages;
    try {
      cleanImages = sanitizeImages(images);
    } catch (err) {
      return { ok: false, error: err.message };
    }
    return automationHandler.sendFollowup(ticketId, text, cleanImages);
  });

  ipcMain.handle('automationTickets:retryPrompt', async (_event, ticketId) => {
    if (!automationHandler || typeof automationHandler.retryPrompt !== 'function') {
      return { ok: false, error: 'automation_prompt_retry_unavailable' };
    }
    return automationHandler.retryPrompt(ticketId);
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