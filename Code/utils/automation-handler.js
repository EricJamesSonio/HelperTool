'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const fileSeeder = require('./fileSeeder');
const flowHistory = require('./flowHistory');
const ticketStore = require('./ticketStore');
const bridgeClient = require('./bridgeClient');
const { buildAutomationPrompt } = require('./automationPrompt');
const { wrapAuditedClient, audit } = require('./bridgeAudit');

const MAX_FILE_BYTES = 512 * 1024;
const MAX_SEND_BYTES = 1800 * 1024;
const MAX_FILE_REQUEST_RETRIES = 1;
const MAX_PROGRESS_REPLIES = 3;
const MAX_IMAGE_PROMPT_RECOVERIES = 1;
const MAX_REVIEW_FOLLOWUP_CHARS = 100000;
const TERMINAL_STATES = new Set(['done', 'failed', 'cancelled']);

let processorPromise;

function isSyntaxNote(value) {
  return /syntax/i.test(String(value || ''));
}

function isProgressReply(text) {
  const value = String(text || '').trim();
  if (!value || value.length > 500) return false;
  if (/```|<<<START|<<<END|\^\|(?:output-results|send-file-contents|provide-codebase|human-review-needed|done-ready-review)\|\^/i.test(value)) {
    return false;
  }
  return /^(?:thinking|planning|analy[sz]ing|reading|reviewing|checking|comparing|adding|updating|implementing|working|building|testing|investigating|looking|writing|preparing)\b/i.test(value);
}

function isImageOnlyClarification(text) {
  const value = String(text || '').slice(0, 2000);
  if (/\^\||<<<START/.test(value)) return false;
  return /\b(?:image|screenshot|picture|attachment)\b/i.test(value)
    && /\b(?:not sure what|what would you like|what do you want|how can i help|need more context)\b/i.test(value);
}

function getProcessor() {
  if (!processorPromise) {
    const file = path.join(__dirname, '..', 'renderer', 'flowTool', 'processor.mjs');
    processorPromise = import(require('url').pathToFileURL(file).href);
  }
  return processorPromise;
}

function within(root, target) {
  const rel = path.relative(root, target);
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

function assertSafeWriteTarget(repoRoot, relPath) {
  const root = fs.realpathSync(repoRoot);
  const target = path.resolve(root, String(relPath || ''));
  if (!within(root, target)) throw new Error('change_path_outside_repo: ' + relPath);
  let current = target;
  while (current !== root) {
    if (fs.existsSync(current) && !within(root, fs.realpathSync(current))) {
      throw new Error('change_path_outside_repo: ' + relPath);
    }
    current = path.dirname(current);
  }
}

function eventNote(body) {
  return String(body.note || body.reason || body.state || body.kind || '').slice(0, 500);
}

function safeConversationUrl(value) {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
    return url.origin + url.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function unreadableFilesReason(requestedPaths, missing) {
  if (!requestedPaths.length) return 'No repo-relative file paths were included in the request.';
  const details = missing.slice(0, 8).map((item) => item.path + ' (' + item.reason + ')');
  if (missing.length > details.length) details.push((missing.length - details.length) + ' more unavailable path(s)');
  return details.length ? 'Unavailable requested files: ' + details.join(', ') : 'None of the requested files could be read.';
}

function createAutomationHandler(ctx) {
  const store = ctx.ticketStore || ticketStore;
  const client = wrapAuditedClient(ctx.bridgeClient || bridgeClient);
  const seeder = ctx.fileSeeder || fileSeeder;
  const history = ctx.flowHistory || flowHistory;
  const send = typeof ctx.send === 'function' ? ctx.send : () => {};
  const onTransition = typeof ctx.onTransition === 'function' ? ctx.onTransition : () => {};
  const docignore = ctx.docignoreUtils;
  const inFlightEvents = new Map();
  const followupsInFlight = new Set();
  const promptRetriesInFlight = new Set();
  let recoveryInstance = null;

  function followupErrorMessage(err) {
    let detail = '';
    const body = err && err.body;
    if (body && typeof body === 'object') {
      detail = typeof body.reason === 'string' ? body.reason
        : typeof body.error === 'string' ? body.error : '';
      if (detail) {
        try {
          const nested = JSON.parse(detail);
          if (nested && typeof nested.reason === 'string') detail = nested.reason;
        } catch {
          // Keep the plain response text when it is not nested JSON.
        }
      }
    }
    if (detail === 'job_missing' || detail === 'job_not_found' || detail === 'job_closed') {
      return 'The Researcher conversation is no longer active. Restart ResearcherTool and use a ticket whose conversation is still open.';
    }
    if (detail === 'not_waiting') {
      return 'ResearcherTool is still processing this conversation. Wait for its reply, then retry the follow-up.';
    }
    if (detail === 'tab_missing') return 'The Researcher account tab used by this ticket is no longer available.';
    if (detail === 'conversation_mismatch') {
      return 'The selected Researcher tab is on a different chat than this ticket. Return to the ticket chat and retry.';
    }
    if (detail === 'conversation_not_found') {
      return 'The selected Researcher tab is not showing an existing conversation for this ticket.';
    }
    if (detail === 'service_mismatch' || detail === 'service_url_mismatch') {
      return 'The selected Researcher tab does not match the AI service used by this ticket.';
    }
    return detail
      ? 'Could not send follow-up: ' + detail
      : 'Could not send follow-up: ' + (err && err.message ? err.message : 'bridge request failed');
  }

  function publish(ticketId) {
    const ticket = store.get(ticketId);
    if (ticket) send('automation:ticket', ticket);
    return ticket;
  }

  function setState(ticketId, state, note, patch) {
    const ticket = store.get(ticketId);
    if (!ticket) throw new Error('ticket_not_found');
    const previousState = ticket.state;
    if (ticket.state !== state) {
      store.transition(ticketId, ticket.state, state, note);
    }
    if (patch) store.update(ticketId, patch);
    const updated = publish(ticketId);
    if (previousState !== state) onTransition(updated, previousState, state);
    return updated;
  }

  async function sendNext(ticket, payload) {
    const command = Object.assign({}, payload, {
      commandId: crypto.randomBytes(16).toString('hex'),
      delivery: 'paste',
    });
    const images = Array.isArray(payload.images) ? payload.images : [];
    if (ticket.passive) {
      passiveCommands.set(ticket.id, command);
    } else {
      let weight = String(payload.text || '').length + String(payload.tree || '').length;
      for (const file of Array.isArray(payload.files) ? payload.files : []) {
        weight += String(file.content || '').length;
      }
      const heavy = images.length > 0 || weight > 150000;
      const result = await client.post(
        '/jobs/' + encodeURIComponent(ticket.id) + '/next',
        command,
        { timeoutMs: heavy ? 120000 : 30000 },
      );
      if (!result || result.ok !== true) throw new Error('researcher_next_failed');
    }
    let title = 'Follow-up sent to browser';
    let text = '';
    if (payload.mode === 'send_files') {
      title = 'Requested files sent to browser';
      text = (payload.files || []).map((file) => file.path + ' (' + Buffer.byteLength(file.content || '', 'utf8') + ' bytes)').join('\n');
    } else if (payload.mode === 'send_tree') {
      title = 'Repository tree sent to browser';
      text = payload.tree || '';
    } else if (payload.mode === 'stop') {
      title = 'Stop sent to browser';
      text = 'HelperTool asked Researcher to stop this job.';
    } else if (payload.mode === 'send_retry') {
      title = payload.title || 'Asked browser to resend complete code blocks';
      text = payload.text || '';
    } else if (payload.mode === 'continue_waiting') {
      title = 'Waiting for Claude to finish its response';
      text = 'Researcher will keep monitoring this conversation without resending the prompt.';
    } else if (payload.mode === 'hold_for_review') {
      title = 'Conversation held for human review';
      text = 'The current AI conversation remains open for a follow-up prompt.';
    } else if (payload.mode === 'send_followup') {
      title = 'Human-review follow-up sent to browser';
      text = payload.text || '';
      if (images.length) {
        text += '\n\n[Images sent: ' + images.map((image) => image.name).join(', ') + ']';
      }
    }
    if (typeof store.addTimeline === 'function') {
      store.addTimeline(ticket.id, { kind: 'outbound', title, text });
      publish(ticket.id);
    }
  }

  async function sendFollowup(ticketId, text, images) {
    const ticket = store.get(ticketId);
    if (!ticket) return { ok: false, error: 'ticket_not_found' };
    if (ticket.state !== 'awaiting_human_review') {
      return { ok: false, error: 'ticket_not_awaiting_review' };
    }
    if (followupsInFlight.has(ticket.id)) {
      return { ok: false, error: 'followup_already_sending' };
    }
    const prompt = String(text || '').trim();
    if (!prompt) return { ok: false, error: 'followup_prompt_required' };
    if (prompt.length > MAX_REVIEW_FOLLOWUP_CHARS) {
      return { ok: false, error: 'followup_prompt_too_long' };
    }
    const attached = Array.isArray(images) ? images : [];
    followupsInFlight.add(ticket.id);
    try {
      const resume = await client.post('/jobs/' + encodeURIComponent(ticket.id) + '/resume', {
        accountId: ticket.accountId,
        serviceId: ticket.serviceId,
        conversationUrl: ticket.conversationUrl || '',
        round: ticket.round,
      });
      if (!resume || resume.ok !== true || !resume.job || resume.job.awaitingHumanReview !== true) {
        const error = new Error('Researcher could not reattach to this ticket conversation');
        error.body = resume;
        throw error;
      }
      const command = { mode: 'send_followup', text: prompt };
      if (attached.length) command.images = attached;
      await sendNext(ticket, command);
      if (typeof store.addTimeline === 'function') {
        store.addTimeline(ticket.id, {
          kind: 'task',
          title: 'Human-review follow-up',
          text: attached.length
            ? prompt + '\n\n[Images sent: ' + attached.map((image) => image.name).join(', ') + ']'
            : prompt,
        });
      }
      setState(ticket.id, 'prompting', 'follow-up prompt sent in the current AI conversation', { error: '' });
      return { ok: true, ticket: publish(ticket.id) };
    } catch (err) {
      const message = err && err.body ? followupErrorMessage(err)
        : err && err.message ? err.message : 'followup_send_failed';
      store.update(ticket.id, { error: message });
      store.log(ticket.id, 'error', message);
      publish(ticket.id);
      return { ok: false, error: message };
    } finally {
      followupsInFlight.delete(ticket.id);
    }
  }

  async function retryPrompt(ticketId) {
    const ticket = store.get(ticketId);
    if (!ticket) return { ok: false, error: 'ticket_not_found' };
    if (ticket.state !== 'failed'
      || !/^prompt_failed: (?:prompt_text_not_in_composer|send_not_ready|input_disabled|no_input)/.test(String(ticket.error || ''))) {
      return { ok: false, error: 'prompt_retry_not_available' };
    }
    if (promptRetriesInFlight.has(ticket.id)) {
      return { ok: false, error: 'prompt_retry_already_running' };
    }
    promptRetriesInFlight.add(ticket.id);
    try {
      const recoveryPrompt = [
        'The previous browser attempt stopped before the task text was sent. Retry the original task in this same open Researcher chat. Do not start a new chat or upload images again; use any ticket images already attached there.',
        await buildAutomationPrompt(Object.assign({}, ticket, { images: [] })),
      ].join('\n\n');
      store.addTimeline(ticket.id, {
        kind: 'task',
        title: 'Manual prompt retry',
        text: ticket.prompt,
      });
      setState(ticket.id, 'prompting', 'manually retrying the task prompt in the current Researcher chat', { error: '' });
      const result = await client.post('/jobs/' + encodeURIComponent(ticket.id) + '/retry-prompt', {
        retryId: crypto.randomBytes(16).toString('hex'),
        accountId: ticket.accountId,
        serviceId: ticket.serviceId,
        repoPath: ticket.repoPath,
        repoName: ticket.repoName,
        conversationUrl: ticket.conversationUrl || '',
        prompt: recoveryPrompt,
      });
      if (!result || result.ok !== true) {
        const detail = result && (result.reason || result.error) || 'researcher_retry_failed';
        throw new Error(String(detail));
      }
      store.addTimeline(ticket.id, {
        kind: 'outbound',
        title: 'Retried task prompt in the current Researcher chat',
        text: recoveryPrompt,
      });
      publish(ticket.id);
      return { ok: true, ticket: store.get(ticket.id) };
    } catch (err) {
      const message = 'prompt_failed: prompt_text_not_in_composer; manual retry failed: '
        + (err && err.message || 'bridge request failed');
      setState(ticket.id, 'failed', message, { error: message });
      store.log(ticket.id, 'error', message);
      return { ok: false, error: message };
    } finally {
      promptRetriesInFlight.delete(ticket.id);
    }
  }

  async function readFiles(ticket, requestedPaths) {
    const root = await fs.promises.realpath(ticket.repoPath);
    if (!docignore || typeof docignore.getIgnoreRules !== 'function') {
      throw new Error('docignore service is unavailable');
    }
    await docignore.getIgnoreRules(ticket.repoPath);
    const { isSensitivePath } = await import('../renderer/researcher/assist/protocol.mjs');
    const reads = await Promise.all(requestedPaths.map(async (requested) => {
      if (typeof requested !== 'string' || !requested.trim()) return null;
      const rel = requested.replace(/[\\/]+/g, path.sep);
      const abs = path.resolve(root, rel);
      if (!within(root, abs)) return { requested, reason: 'outside_repo' };
      if (isSensitivePath(requested) || docignore.isIgnored(abs, ticket.repoPath)) {
        return { requested, reason: 'ignored' };
      }
      try {
        const real = await fs.promises.realpath(abs);
        const stat = await fs.promises.stat(real);
        if (!within(root, real) || !stat.isFile() || stat.size > MAX_FILE_BYTES) {
          return { requested, reason: 'not_readable' };
        }
        const content = await fs.promises.readFile(real, 'utf8');
        return { requested, size: stat.size, content };
      } catch {
        return { requested, reason: 'not_found' };
      }
    }));
    const files = [];
    const missing = [];
    let totalBytes = 0;
    for (const item of reads) {
      if (!item) continue;
      if (item.reason) {
        missing.push({ path: item.requested, reason: item.reason });
        continue;
      }
      if (totalBytes + item.size > MAX_SEND_BYTES) {
        missing.push({ path: item.requested, reason: 'send_limit' });
        continue;
      }
      files.push({ path: item.requested.replace(/\\/g, '/'), content: item.content });
      totalBytes += item.size;
    }
    passiveMissing.set(ticket.id, missing);
    return { files, missing };
  }

  async function buildTree(ticket) {
    if (!docignore || typeof docignore.getIgnoreRules !== 'function') {
      throw new Error('docignore service is unavailable');
    }
    await docignore.getIgnoreRules(ticket.repoPath);
    const tree = await ctx.fileOps.getFolderTree(ticket.repoPath, ticket.repoPath);
    const { isSensitivePath } = await import('../renderer/researcher/assist/protocol.mjs');
    const lines = [];
    const walk = (nodes, prefix) => {
      for (let i = 0; i < nodes.length; i += 1) {
        const node = nodes[i];
        if (isSensitivePath(node.name)) continue;
        const last = i === nodes.length - 1;
        lines.push(prefix + (last ? '`-- ' : '|-- ') + node.name + (node.type === 'folder' ? '/' : ''));
        if (node.type === 'folder') walk(node.children || [], prefix + (last ? '    ' : '|   '));
      }
    };
    lines.push(path.basename(ticket.repoPath) + '/');
    walk(tree, '');
    return lines.join('\n');
  }

  async function applyChanges(ticket, review) {
    if (!review.entries.length) throw new Error(review.error || 'no_file_changes');
    const previewEntries = review.entries.map((entry) => {
      assertSafeWriteTarget(ticket.repoPath, entry.relPath);
      return Object.assign({}, entry, { resolved: entry.relPath.replace(/\\/g, '/') });
    });
    const preview = await seeder.previewContent(ticket.repoPath, previewEntries);
    if (!preview || !Array.isArray(preview.details)) throw new Error('file_preview_failed');
    const accepted = [];
    const failed = [];
    const ignoredSyntax = [];
    for (let i = 0; i < review.entries.length; i += 1) {
      const entry = review.entries[i];
      const detail = preview.details[i];
      const notes = detail ? [detail.warning, detail.parseWarning].filter(Boolean) : [];
      const blocking = notes.find((note) => !isSyntaxNote(note));
      if (!detail || !detail.resolved || detail.ambiguous || blocking) {
        failed.push({ path: entry.relPath, reason: blocking || 'ambiguous_or_invalid_path' });
        continue;
      }
      for (const note of notes) ignoredSyntax.push(entry.relPath + ' - ' + note);
      assertSafeWriteTarget(ticket.repoPath, detail.resolved);
      accepted.push(Object.assign({}, entry, {
        resolved: detail.resolved,
        content: detail.content,
        allowInvalid: true,
      }));
    }
    let applied = [];
    let historyId = null;
    if (accepted.length) {
      const result = await history.applyWithHistory(ticket.repoPath, accepted, {
        title: 'Automation: ' + ticket.title,
      });
      if (!result || result.error) throw new Error((result && result.error) || 'apply_failed');
      applied = [...(result.created || []), ...(result.overwritten || []), ...(result.patched || [])];
      historyId = result.historyId || null;
      for (const err of result.errors || []) {
        failed.push({ path: err.path || err.original || '', reason: err.error || err.warning || 'apply_failed' });
      }
    }
    return { applied, failed, historyId, ignoredSyntax };
  }

  async function recoverMalformedOutput(ticket, reason) {
    const attempts = Number(ticket.formatRetryCount) || 0;
    if (attempts < 1) {
      const text = [
        'The previous code response could not be applied because HelperTool could not parse a complete file block.',
        'Reason: ' + reason,
        'Please resend the entire result now. Put ^|output-results|^ alone on the first line, then one ```text container for the whole batch.',
        'For each file use its full repo-relative path on a line, then <<<START, the complete file contents, and <<<END on its own line.',
        'Do not omit either delimiter or truncate the file. Put ^|done-ready-review|^ after the closing code container.',
        'Do not say that the changes were applied; HelperTool applies them locally.',
      ].join('\n');
      store.update(ticket.id, { formatRetryCount: attempts + 1 });
      store.log(ticket.id, 'warn', 'Code output was incomplete or malformed; asking the browser to resend it once. ' + reason);
      publish(ticket.id);
      await sendNext(ticket, { mode: 'send_retry', text });
      return;
    }

    const failure = 'Could not parse a complete code response after one retry: ' + reason;
    setState(ticket.id, 'failed', failure, { error: failure });
    store.log(ticket.id, 'error', failure);
    publish(ticket.id);
    await sendNext(ticket, { mode: 'stop' });
  }

  async function handleReply(ticket, text) {
    const processor = await getProcessor();
    const result = processor.processAutomationText(ticket.repoPath, text);
    if (result.kind !== 'unknown' && Number(ticket.progressReplyCount)) {
      store.update(ticket.id, { progressReplyCount: 0 });
    }
    if (result.kind === 'file_request') {
      const echoMatch = /^\s*repo=(.+?)\s*$/im.exec(text);
      let echoedRepo = echoMatch ? echoMatch[1].trim() : '';
      if (echoedRepo) {
        try { echoedRepo = decodeURIComponent(echoedRepo); } catch { /* compare the literal echo below */ }
      }
      if (echoMatch && echoedRepo.toLowerCase() !== ticket.repoName.trim().toLowerCase()) {
        setState(ticket.id, 'failed', 'repo_mismatch', { error: 'repo_mismatch' });
        await sendNext(ticket, { mode: 'stop' });
        return;
      }
      setState(ticket.id, 'reading_files', 'reading requested files');
      const { files, missing } = await readFiles(ticket, result.paths);
      if (!files.length) {
        const reason = unreadableFilesReason(result.paths, missing);
        const failures = Number(ticket.fileRequestRetryCount) || 0;
        if (failures < MAX_FILE_REQUEST_RETRIES) {
          const repoEcho = encodeURIComponent(ticket.repoName);
          const text = [
            'I could not read the files from your previous request.',
            reason,
            'Please continue the same task. If you still need context, resend one valid ^|send-file-contents|^ request inside a ```text block, with repo=' + repoEcho + ' and full existing repo-relative file paths, one per line.',
            'If you need to discover the repository structure, use ^|provide-codebase|^. If no more files are needed, continue with the normal output or review marker.',
          ].join('\n');
          store.update(ticket.id, { fileRequestRetryCount: failures + 1, error: '' });
          store.log(ticket.id, 'warn', 'Could not read the requested files; asking the AI to correct its request. ' + reason);
          if (typeof store.addTimeline === 'function') {
            store.addTimeline(ticket.id, {
              kind: 'status',
              title: 'Requested files unavailable',
              text: reason,
            });
          }
          publish(ticket.id);
          setState(ticket.id, 'prompting', 'asking the AI to correct its file request', { error: '' });
          await sendNext(ticket, {
            mode: 'send_retry',
            text,
            title: 'Asked AI to correct its file request',
          });
          return;
        }
        const failure = 'no_readable_files: ' + reason;
        setState(ticket.id, 'failed', failure, { error: failure });
        store.log(ticket.id, 'error', failure);
        await sendNext(ticket, { mode: 'stop' });
        return;
      }
      store.update(ticket.id, {
        sentFiles: ticket.sentFiles.concat(files.map((file) => file.path)),
        round: Number(ticket.round) || 0,
        fileRequestRetryCount: 0,
      });
      store.log(ticket.id, 'info', 'Sent ' + files.length + ' requested file(s)'
        + (missing.length ? '; ' + missing.length + ' omitted' : ''));
      publish(ticket.id);
      setState(ticket.id, 'sending_files', 'sending requested files');
      await sendNext(ticket, { mode: 'send_files', files });
      return;
    }
    if (result.kind === 'codebase_request') {
      setState(ticket.id, 'sending_tree', 'building repository tree');
      const tree = await buildTree(ticket);
      await sendNext(ticket, { mode: 'send_tree', tree });
      return;
    }
    if (result.kind === 'file_changes') {
      if (result.review.error) {
        await recoverMalformedOutput(ticket, result.review.error);
        return;
      }
      setState(ticket.id, 'applying', 'applying assistant changes');
      const { isSensitivePath } = await import('../renderer/researcher/assist/protocol.mjs');
      for (const entry of result.review.entries) {
        assertSafeWriteTarget(ticket.repoPath, entry.relPath);
        if (isSensitivePath(entry.relPath)) throw new Error('change_path_is_sensitive: ' + entry.relPath);
      }
      const applied = await applyChanges(ticket, result.review);
      const nextState = applied.applied.length ? 'awaiting_human_review' : 'failed';
      const failureReason = applied.failed
        .map((file) => file.path + ': ' + file.reason)
        .join('; ') || 'The seeder did not change any files.';
      const stateNote = applied.applied.length
        ? 'changes applied; review required'
        : 'no changes applied: ' + failureReason;
      setState(ticket.id, nextState, stateNote, {
        appliedFiles: applied.applied,
        failedFiles: applied.failed,
        historyId: applied.historyId,
        error: applied.applied.length ? '' : failureReason,
        reviewAcked: false,
      });
      if (applied.ignoredSyntax.length) {
        store.log(ticket.id, 'warn', 'Syntax checker warnings ignored, files applied anyway: '
          + applied.ignoredSyntax.join('; '));
      }
      store.log(ticket.id, applied.applied.length ? 'info' : 'error', [
        applied.applied.length ? 'Applied: ' + applied.applied.join(', ') : 'No files applied.',
        applied.failed.length
          ? 'Skipped: ' + applied.failed.map((file) => file.path + ' (' + file.reason + ')').join('; ')
          : '',
      ].filter(Boolean).join(' '));
      await sendNext(ticket, { mode: applied.applied.length ? 'hold_for_review' : 'stop' });
      return;
    }
    if (result.kind === 'human_review' || result.kind === 'done_ready_review') {
      setState(ticket.id, 'awaiting_human_review', result.kind, { reviewAcked: false });
      for (const line of result.lines || []) store.log(ticket.id, 'info', line);
      publish(ticket.id);
      await sendNext(ticket, { mode: 'hold_for_review' });
      return;
    }
    const progressReplyCount = Number(ticket.progressReplyCount) || 0;
    if (isProgressReply(text) && progressReplyCount < MAX_PROGRESS_REPLIES) {
      const count = progressReplyCount + 1;
      store.update(ticket.id, { progressReplyCount: count, error: '' });
      store.addTimeline(ticket.id, {
        kind: 'status',
        title: 'Claude is still working',
        text: String(text).trim(),
      });
      store.log(ticket.id, 'info', "Received an intermediate progress update; waiting for Claude's final response.");
      publish(ticket.id);
      await sendNext(ticket, { mode: 'continue_waiting' });
      return;
    }
    if (isProgressReply(text)) {
      await recoverMalformedOutput(ticket, 'Claude sent multiple progress updates without a final HelperTool response.');
      return;
    }
    const imagePromptRecoveries = Number(ticket.imagePromptRecoveryCount) || 0;
    if (result.kind === 'unknown'
      && Array.isArray(ticket.images)
      && ticket.images.length
      && imagePromptRecoveries < MAX_IMAGE_PROMPT_RECOVERIES
      && isImageOnlyClarification(text)) {
      const prompt = await buildAutomationPrompt(Object.assign({}, ticket, { images: [] }));
      const recoveryText = [
        'The preceding turn delivered the image, but not the task instructions. The image is already attached earlier in this conversation; do not ask for it again or claim that no task was provided.',
        'Continue the same HelperTool task using the task and response protocol below.',
        prompt,
      ].join('\n\n');
      store.update(ticket.id, { imagePromptRecoveryCount: imagePromptRecoveries + 1, error: '' });
      store.log(ticket.id, 'warn', 'The AI received the image without the task text; resending the task once in the existing conversation.');
      store.addTimeline(ticket.id, {
        kind: 'status',
        title: 'Resending task text without re-uploading the image',
        text: 'The AI indicated that the image arrived without the task instructions. The task is being resent in this conversation.',
      });
      publish(ticket.id);
      setState(ticket.id, 'prompting', 'resending task text without re-uploading the image', { error: '' });
      await sendNext(ticket, {
        mode: 'send_retry',
        text: recoveryText,
        title: 'Resent task text without re-uploading the image',
      });
      return;
    }
    setState(ticket.id, 'failed', 'unrecognized_reply', { error: 'unrecognized_reply' });
    store.log(ticket.id, 'error', String(text || '').slice(0, 2000));
    publish(ticket.id);
    await sendNext(ticket, { mode: 'stop' });
  }

  async function processEvent(body, ticket) {
    if (!body || typeof body.ticketId !== 'string' || typeof body.kind !== 'string') {
      throw new Error('invalid_event');
    }
    if (TERMINAL_STATES.has(ticket.state) && body.kind !== 'stop_ack') {
      store.log(ticket.id, 'warn', 'Ignored event after terminal state: ' + body.kind);
      publish(ticket.id);
      return { ok: true, ignored: true };
    }
    if (body.kind === 'state' || body.kind === 'created') {
      const state = body.to || body.state;
      if (state === 'awaiting_next') return { ok: true, ignored: true };
      if (typeof state === 'string') {
        const patch = {
          round: Number.isFinite(body.round) ? body.round : ticket.round,
        };
        const conversationUrl = safeConversationUrl(body.conversationUrl);
        if (conversationUrl) patch.conversationUrl = conversationUrl;
        setState(ticket.id, state, eventNote(body), {
          ...patch,
        });
      } else {
        store.log(ticket.id, 'info', eventNote(body));
        publish(ticket.id);
      }
      return { ok: true };
    }
    if (body.kind === 'reply') {
      if (typeof body.text !== 'string') throw new Error('reply_text_required');
      const replyPatch = { round: Number.isFinite(body.round) ? body.round : ticket.round };
      const conversationUrl = safeConversationUrl(body.conversationUrl);
      if (conversationUrl) replyPatch.conversationUrl = conversationUrl;
      store.update(ticket.id, replyPatch);
      if (typeof store.addTimeline === 'function') {
        store.addTimeline(ticket.id, {
          kind: 'reply',
          title: 'Browser reply · round ' + (Number.isFinite(body.round) ? body.round : ticket.round),
          text: body.text,
        });
        publish(ticket.id);
      }
      try {
        await handleReply(store.get(ticket.id), body.text);
      } catch (err) {
        const reason = err && err.message ? err.message : 'reply_processing_failed';
        const current = store.get(ticket.id);
        if (current && !TERMINAL_STATES.has(current.state)) {
          setState(ticket.id, 'failed', reason, { error: reason });
          store.log(ticket.id, 'error', 'Reply processing failed: ' + reason);
          publish(ticket.id);
        }
      }
      return { ok: true };
    }
    if (body.kind === 'failed') {
      setState(ticket.id, 'failed', eventNote(body), { error: String(body.reason || 'researcher_failed') });
      return { ok: true };
    }
    if (body.kind === 'cancelled') {
      setState(ticket.id, 'cancelled', eventNote(body));
      return { ok: true };
    }
    if (body.kind === 'stop_ack') return { ok: true };
    store.log(ticket.id, 'warn', 'Ignored event: ' + body.kind);
    publish(ticket.id);
    return { ok: true, ignored: true };
  }

  function getRecovery() {
    if (!recoveryInstance) {
      const { createAutomationRecovery } = require('./automationRecovery');
      recoveryInstance = createAutomationRecovery({
        store,
        client,
        publish,
        replay: (event) => handleEvent(event, { replay: true }),
      });
    }
    return recoveryInstance;
  }

  function recordDiagnostic(body, ticket) {
    const code = String(body.code || 'diagnostic').slice(0, 80);
    const parts = [];
    for (const key of ['detail', 'attempt', 'method', 'textLen', 'chips', 'attachments']) {
      if (body[key] !== undefined && body[key] !== '') parts.push(key + '=' + String(body[key]).slice(0, 200));
    }
    const text = parts.join(' ');
    const patch = { imageDiagnostic: code };
    if (code === 'post_send_text_missing') patch.imagePromptRecoveryCount = MAX_IMAGE_PROMPT_RECOVERIES;
    store.update(ticket.id, patch);
    store.log(ticket.id, 'warn', 'Researcher diagnostic ' + code + (text ? ': ' + text : ''));
    if (typeof store.addTimeline === 'function') {
      store.addTimeline(ticket.id, {
        kind: 'status',
        title: 'Researcher diagnostic: ' + code,
        text,
      });
    }
    publish(ticket.id);
    return Promise.resolve({ ok: true });
  }

  async function handleEvent(body, options) {
    if (!body || typeof body.ticketId !== 'string' || typeof body.kind !== 'string') {
      throw new Error('invalid_event');
    }
    let ticket = store.get(body.ticketId);
    if (!ticket) throw new Error('ticket_not_found');
    const eventId = typeof body.eventId === 'string' ? body.eventId : '';
    if (eventId.length > 128) throw new Error('invalid_event_id');
    const replaying = !!options && options.replay === true;
    audit('event_in', {
      ticketId: body.ticketId,
      jobId: body.jobId,
      eventId,
      seq: Number.isFinite(body.seq) ? body.seq : undefined,
      kind: body.kind,
      replay: replaying,
    });
    if (!replaying && getRecovery().hasGap(ticket, body)) {
      await getRecovery().resyncEvents(ticket.id);
      ticket = store.get(ticket.id) || ticket;
    }
    if (eventId && Array.isArray(ticket.processedEventIds) && ticket.processedEventIds.includes(eventId)) {
      getRecovery().advanceSeq(ticket.id, body);
      return { ok: true, duplicate: true };
    }
    const key = eventId ? ticket.id + ':' + eventId : '';
    if (key && inFlightEvents.has(key)) return inFlightEvents.get(key);
    const work = body.kind === 'diagnostic'
      ? recordDiagnostic(body, ticket)
      : processEvent(body, ticket);
    const processing = work.then((result) => {
      if (eventId && typeof store.recordProcessedEvent === 'function') {
        store.recordProcessedEvent(ticket.id, eventId);
      }
      getRecovery().advanceSeq(ticket.id, body);
      return result;
    }).finally(() => {
      if (key) inFlightEvents.delete(key);
    });
    if (key) inFlightEvents.set(key, processing);
    return processing;
  }

  return { handleEvent, publish, sendFollowup, retryPrompt };
}

module.exports = { createAutomationHandler };
const passiveCommands = new Map();
const passiveMissing = new Map();

function takePassiveCommand(ticketId) {
  const command = passiveCommands.get(ticketId) || null;
  passiveCommands.delete(ticketId);
  return command;
}

function takePassiveMissing(ticketId) {
  const missing = passiveMissing.get(ticketId) || [];
  passiveMissing.delete(ticketId);
  return missing;
}

module.exports.takePassiveCommand = takePassiveCommand;
module.exports.takePassiveMissing = takePassiveMissing;
