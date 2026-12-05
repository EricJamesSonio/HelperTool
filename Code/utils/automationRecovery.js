'use strict';

const ACTIVE_JOB_STATES = new Set([
  'queued', 'waking', 'ready', 'uploading_images', 'prompting', 'llm_working',
  'reading_files', 'sending_files', 'sending_tree', 'applying',
]);

function reasonOf(err) {
  const body = err && err.body;
  if (body && typeof body === 'object') {
    if (typeof body.reason === 'string' && body.reason) return body.reason;
    if (typeof body.error === 'string' && body.error) {
      try {
        const nested = JSON.parse(body.error);
        if (nested && typeof nested.reason === 'string') return nested.reason;
      } catch {
        // Keep the plain error text.
      }
      return body.error;
    }
  }
  return err && err.message ? err.message : 'bridge_error';
}

function createAutomationRecovery(ctx) {
  const store = ctx.store;
  const client = ctx.client;
  const replay = typeof ctx.replay === 'function' ? ctx.replay : async () => ({ ok: true });
  const publish = typeof ctx.publish === 'function' ? ctx.publish : () => {};
  const inFlight = new Map();

  function expectedAfter(ticket, body) {
    const jobId = body && typeof body.jobId === 'string' ? body.jobId : '';
    if (jobId && ticket.lastEventJobId && ticket.lastEventJobId !== jobId) return 0;
    return Number(ticket.lastEventSeq) || 0;
  }

  function hasGap(ticket, body) {
    return !!body && Number.isFinite(body.seq) && body.seq > expectedAfter(ticket, body) + 1;
  }

  function advanceSeq(ticketId, body) {
    if (!body || !Number.isFinite(body.seq)) return;
    const ticket = store.get(ticketId);
    if (!ticket) return;
    let last = expectedAfter(ticket, body);
    if (body.seq === last + 1) last = body.seq;
    const patch = { lastEventSeq: last };
    if (typeof body.jobId === 'string' && body.jobId) patch.lastEventJobId = body.jobId;
    store.update(ticketId, patch);
  }

  function resyncEvents(ticketId, options) {
    if (inFlight.has(ticketId)) return inFlight.get(ticketId);
    const run = (async () => {
      const ticket = store.get(ticketId);
      if (!ticket) return { ok: false, error: 'ticket_not_found' };
      const opts = options && typeof options === 'object' ? options : {};
      const after = Number.isFinite(opts.after) ? opts.after : (Number(ticket.lastEventSeq) || 0);
      let data;
      try {
        data = await client.get('/jobs/' + encodeURIComponent(ticketId) + '/events?after=' + after);
      } catch (err) {
        return { ok: false, error: reasonOf(err), status: (err && err.status) || 0 };
      }
      const events = Array.isArray(data && data.events)
        ? data.events.slice().sort((a, b) => (Number(a.seq) || 0) - (Number(b.seq) || 0))
        : [];
      let replayed = 0;
      for (const event of events) {
        try {
          const result = await replay(event);
          if (result && !result.duplicate && !result.ignored) replayed += 1;
        } catch (err) {
          return { ok: false, error: reasonOf(err), replayed };
        }
      }
      return { ok: true, replayed, lastSeq: Number(data && data.lastSeq) || 0 };
    })().finally(() => inFlight.delete(ticketId));
    inFlight.set(ticketId, run);
    return run;
  }

  async function jobStatus(ticketId) {
    try {
      const job = await client.get('/jobs/' + encodeURIComponent(ticketId), { retries: 1 });
      return { status: 'exists', job };
    } catch (err) {
      const reason = reasonOf(err);
      if ((err && err.status === 404) || reason === 'job_missing') return { status: 'missing', reason };
      return { status: 'unreachable', reason };
    }
  }

  async function reconcileCreate(ticketId) {
    const info = await jobStatus(ticketId);
    if (info.status === 'exists') return { ok: true, adopted: true, job: info.job };
    if (info.status === 'missing') return { ok: false, reason: 'job_missing' };
    return { ok: false, reason: 'researcher_unreachable', detail: info.reason };
  }

  async function ensureResearcherReady() {
    if (typeof client.checkHealth !== 'function') return { ok: true, skipped: true };
    return client.checkHealth();
  }

  function failTicket(ticketId, message) {
    const ticket = store.get(ticketId);
    if (!ticket) return;
    store.transition(ticketId, ticket.state, 'failed', message);
    store.update(ticketId, { error: message });
    store.log(ticketId, 'error', message);
    publish(ticketId);
  }

  async function reconcileTickets() {
    const health = await ensureResearcherReady();
    const tickets = typeof store.list === 'function' ? store.list() : [];
    const open = tickets.filter((ticket) => ACTIVE_JOB_STATES.has(ticket.state));
    const summary = {
      ok: health.ok !== false, health, checked: open.length, adopted: 0, failed: 0, skipped: 0,
    };
    if (health.ok === false && health.reason === 'researcher_not_running') {
      summary.skipped = open.length;
      return summary;
    }
    for (const ticket of open) {
      const info = await jobStatus(ticket.id);
      if (info.status === 'exists') {
        await resyncEvents(ticket.id);
        summary.adopted += 1;
      } else if (info.status === 'missing') {
        failTicket(ticket.id, 'researcher_job_missing: the Researcher no longer has this job; start the ticket again');
        summary.failed += 1;
      } else {
        summary.skipped += 1;
      }
    }
    return summary;
  }

  return {
    hasGap,
    advanceSeq,
    resyncEvents,
    reconcileCreate,
    reconcileTickets,
    ensureResearcherReady,
  };
}

module.exports = { createAutomationRecovery, ACTIVE_JOB_STATES };