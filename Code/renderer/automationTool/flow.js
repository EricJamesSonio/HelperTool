export const STEPS = [
  { key: 'queued', label: 'Queued', states: ['draft', 'queued'], desc: 'The ticket was created and is waiting to start.' },
  { key: 'wake', label: 'Wake account', states: ['waking', 'ready'], desc: 'The selected AI account is being woken and prepared.' },
  { key: 'images', label: 'Attach images', states: ['uploading_images'], desc: 'The selected images are being attached to the AI message.' },
  { key: 'prompt', label: 'Send prompt', states: ['prompting'], desc: 'The task prompt is being typed into the AI chat.' },
  { key: 'ai', label: 'AI working', states: ['llm_working'], desc: 'Claude is processing the task or a tool call; HelperTool waits for a complete response.' },
  { key: 'read', label: 'Read files', states: ['reading_files'], desc: 'The AI asked for files and HelperTool is reading them.' },
  { key: 'send', label: 'Send context', states: ['sending_files', 'sending_tree'], desc: 'Requested files or the folder tree are sent back to the AI.' },
  { key: 'apply', label: 'Apply code', states: ['applying'], desc: 'The AI code batch is being dry-run and applied to the repository.' },
  { key: 'review', label: 'Human review', states: ['awaiting_human_review'], human: true, desc: 'A person must review the applied changes, then mark them reviewed or revert them.' },
  { key: 'done', label: 'Done', states: ['done'], desc: 'The ticket is finished.' },
];

const TERMINAL = new Set(['done', 'failed', 'cancelled']);

export function stepIndexOf(stateName) {
  return STEPS.findIndex((step) => step.states.includes(stateName));
}

export function stateLabel(stateName) {
  return String(stateName || 'unknown').replace(/_/g, ' ');
}

export function categoryOf(stateName) {
  if (stateName === 'awaiting_human_review') return 'review';
  if (stateName === 'done') return 'done';
  if (stateName === 'awaiting_next') return 'active';
  if (stateName === 'failed' || stateName === 'cancelled'
    || (stepIndexOf(stateName) < 0 && !TERMINAL.has(stateName))) return 'failed';
  return 'active';
}

export function fmtDuration(ms) {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total < 60) return total + 's';
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return minutes + 'm ' + String(total % 60).padStart(2, '0') + 's';
  return Math.floor(minutes / 60) + 'h ' + (minutes % 60) + 'm';
}

export function timeAgo(ts) {
  if (!ts) return '';
  const diff = Math.max(0, Date.now() - ts);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return minutes + 'm ago';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + 'h ago';
  return Math.floor(hours / 24) + 'd ago';
}

function eventsOf(ticket) {
  return Array.isArray(ticket.events)
    ? ticket.events.filter((event) => event && typeof event === 'object')
    : [];
}

function segmentsOf(ticket) {
  const events = eventsOf(ticket).slice().sort((a, b) => (Number(a.at) || 0) - (Number(b.at) || 0));
  const now = Date.now();
  const segments = [];
  if (!events.length) {
    segments.push({ state: ticket.state, start: ticket.createdAt || now, end: now, note: '' });
    return segments;
  }
  segments.push({
    state: events[0].from || 'draft',
    start: ticket.createdAt || events[0].at,
    end: events[0].at,
    note: '',
  });
  events.forEach((event, index) => {
    const next = events[index + 1];
    const end = next ? next.at : (TERMINAL.has(event.to) ? event.at : now);
    segments.push({ state: event.to, start: event.at, end, note: event.note || '' });
  });
  return segments;
}

export function computeSteps(ticket) {
  const segments = segmentsOf(ticket);
  const steps = [];
  for (const segment of segments) {
    const def = STEPS.find((item) => item.states.includes(segment.state));
    if (!def) continue;
    const previous = steps[steps.length - 1];
    if (previous && previous.def.key === def.key) {
      previous.duration += Math.max(0, segment.end - segment.start);
      if (segment.note) previous.note = segment.note;
      previous.windows.push([segment.start, segment.end]);
    } else {
      steps.push({
        def,
        index: steps.length,
        status: 'pending',
        visits: 1,
        duration: Math.max(0, segment.end - segment.start),
        enteredAt: segment.start,
        note: segment.note || '',
        windows: [[segment.start, segment.end]],
      });
    }
  }
  let stateName = ticket.state;
  if (stateName === 'awaiting_next') {
    const previous = [...segments].reverse().find((segment) => stepIndexOf(segment.state) >= 0);
    stateName = previous ? previous.state : 'llm_working';
  }
  if (!steps.length) {
    steps.push({
      def: STEPS[0],
      index: 0,
      status: 'pending',
      visits: 0,
      duration: 0,
      enteredAt: 0,
      note: '',
      windows: [],
    });
  }
  const ended = stateName === 'failed' || stateName === 'cancelled'
    || (!TERMINAL.has(stateName) && stepIndexOf(stateName) < 0);
  let current = -1;
  for (let i = 0; i < steps.length; i += 1) {
    if (steps[i].def.states.includes(stateName)) current = i;
  }
  if (current < 0) current = steps.length - 1;
  steps.forEach((step, index) => {
    if (stateName === 'done') step.status = 'done';
    else if (index < current) step.status = 'done';
    else if (index === current) {
      if (ended) step.status = stateName === 'cancelled' ? 'cancelled' : 'failed';
      else step.status = step.def.human ? 'waiting' : 'active';
    }
  });
  return { steps, current, ended };
}

export function statusText(step) {
  if (step.status === 'done') return step.visits ? 'Completed' : 'Skipped';
  if (step.status === 'active') return 'In progress';
  if (step.status === 'waiting') return 'Needs your review';
  if (step.status === 'failed') return 'Failed here';
  if (step.status === 'cancelled') return 'Cancelled here';
  return 'Pending';
}

export function ticketTimeline(ticket) {
  const entries = Array.isArray(ticket.timeline) ? ticket.timeline.slice() : [];
  if (ticket.prompt && !entries.some((entry) => entry.kind === 'task')) {
    entries.push({ at: ticket.createdAt, kind: 'task', title: 'Task submitted', text: ticket.prompt });
  }
  const stateKeys = new Set(entries
    .filter((entry) => entry.kind === 'state')
    .map((entry) => [entry.at, entry.from, entry.to].join('|')));
  const events = eventsOf(ticket);
  for (const event of events) {
    const key = [event.at, event.from, event.to].join('|');
    if (stateKeys.has(key)) continue;
    stateKeys.add(key);
    entries.push({
      at: event.at,
      kind: 'state',
      title: event.to,
      text: event.note,
      from: event.from,
      to: event.to,
    });
  }
  const logKeys = new Set(entries
    .filter((entry) => entry.kind === 'log')
    .map((entry) => [entry.at, entry.title, entry.text].join('|')));
  const stateLogKeys = new Set(events.map((event) => [event.at, event.note].join('|')));
  const log = Array.isArray(ticket.log) ? ticket.log : [];
  for (const entry of log) {
    const title = entry.level || 'info';
    const text = entry.msg;
    if (stateLogKeys.has([entry.at, text].join('|')) || logKeys.has([entry.at, title, text].join('|'))) continue;
    logKeys.add([entry.at, title, text].join('|'));
    entries.push({ at: entry.at, kind: 'log', title, text });
  }
  return entries.sort((a, b) => (a.at || 0) - (b.at || 0));
}

export function entriesForStep(entries, step) {
  return entries.filter((entry) => {
    const at = Number(entry.at) || 0;
    return step.windows.some(([start, end]) => (at >= start && at < end) || (start === end && at === start));
  });
}