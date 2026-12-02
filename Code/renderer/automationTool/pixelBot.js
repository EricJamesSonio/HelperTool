import { fmtDuration, timeAgo } from './flow.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const PALETTE = ['#60a5fa', '#34d399', '#f472b6', '#fbbf24', '#a78bfa', '#fb923c', '#2dd4bf', '#f87171'];

const AGENT_LINES = {
  draft: 'Getting ready',
  queued: 'Waiting in the queue',
  waking: 'Waking up the AI account',
  ready: 'Account is awake',
  prompting: 'Typing the task prompt',
  llm_working: 'Thinking',
  reading_files: 'Reading the files it asked for',
  sending_files: 'Handing the files back',
  sending_tree: 'Mapping the folder tree',
  applying: 'Applying the code',
  awaiting_human_review: 'Waiting for your review',
  done: 'All done',
  failed: 'Hit a problem',
  cancelled: 'Stopped',
};

let timer = null;
let tickRoot = null;

function hashOf(value) {
  const str = String(value || '');
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function botColor(id) {
  return PALETTE[hashOf(id) % PALETTE.length];
}

export function botMood(stateName) {
  if (stateName === 'done') return 'done';
  if (stateName === 'failed') return 'failed';
  if (stateName === 'cancelled') return 'cancelled';
  if (stateName === 'awaiting_human_review') return 'waiting';
  if (stateName === 'draft' || stateName === 'queued') return 'idle';
  return 'active';
}

export function agentLine(ticket) {
  let text = AGENT_LINES[ticket.state] || String(ticket.state || 'Working').replace(/_/g, ' ');
  if (ticket.state === 'llm_working' && Number(ticket.round) > 0) {
    text += ' - round ' + ticket.round;
  }
  return text;
}

export function lastChangeAt(ticket) {
  const events = ticket.events || [];
  if (events.length) return events[events.length - 1].at;
  return ticket.createdAt || Date.now();
}

function rect(parent, x, y, w, h, cls) {
  const el = document.createElementNS(SVG_NS, 'rect');
  el.setAttribute('x', String(x));
  el.setAttribute('y', String(y));
  el.setAttribute('width', String(w));
  el.setAttribute('height', String(h));
  el.setAttribute('class', cls);
  parent.appendChild(el);
  return el;
}

function group(parent, cls) {
  const el = document.createElementNS(SVG_NS, 'g');
  el.setAttribute('class', cls);
  parent.appendChild(el);
  return el;
}

function drawEyes(parent, mood) {
  if (mood === 'done') {
    rect(parent, 2, 5, 1, 1, 'b-eye');
    rect(parent, 3, 4, 1, 1, 'b-eye');
    rect(parent, 4, 5, 1, 1, 'b-eye');
    rect(parent, 7, 5, 1, 1, 'b-eye');
    rect(parent, 8, 4, 1, 1, 'b-eye');
    rect(parent, 9, 5, 1, 1, 'b-eye');
    return;
  }
  if (mood === 'failed') {
    for (const x of [2, 7]) {
      rect(parent, x, 3, 1, 1, 'b-eye');
      rect(parent, x + 2, 3, 1, 1, 'b-eye');
      rect(parent, x + 1, 4, 1, 1, 'b-eye');
      rect(parent, x, 5, 1, 1, 'b-eye');
      rect(parent, x + 2, 5, 1, 1, 'b-eye');
    }
    return;
  }
  if (mood === 'cancelled') {
    rect(parent, 3, 5, 2, 1, 'b-eye');
    rect(parent, 7, 5, 2, 1, 'b-eye');
    return;
  }
  if (mood === 'waiting') {
    rect(parent, 3, 3, 2, 3, 'b-eye');
    rect(parent, 7, 3, 2, 3, 'b-eye');
    return;
  }
  rect(parent, 3, 4, 2, 2, 'b-eye');
  rect(parent, 7, 4, 2, 2, 'b-eye');
}

function drawMouth(parent, mood) {
  if (mood === 'done') {
    rect(parent, 3, 6, 1, 1, 'b-mouth');
    rect(parent, 8, 6, 1, 1, 'b-mouth');
    rect(parent, 4, 7, 4, 1, 'b-mouth');
    return;
  }
  if (mood === 'failed') {
    rect(parent, 3, 7, 1, 1, 'b-mouth');
    rect(parent, 8, 7, 1, 1, 'b-mouth');
    rect(parent, 4, 6, 4, 1, 'b-mouth');
    return;
  }
  if (mood === 'active') {
    rect(parent, 4, 6, 4, 1, 'b-mouth');
    return;
  }
  rect(parent, 5, 6, 2, 1, 'b-mouth');
}

export function createBot(id, mood, size = 40) {
  const hash = hashOf(id);
  const variant = (hash >>> 4) % 3;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('class', 'atk-bot');
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.setAttribute('aria-hidden', 'true');
  svg.dataset.mood = mood;
  svg.style.setProperty('--bot', PALETTE[hash % PALETTE.length]);

  const all = group(svg, 'b-all');
  if (variant === 0) {
    rect(all, 5, 1, 2, 1, 'b-body');
    rect(all, 5, 0, 2, 1, 'b-tip');
  } else if (variant === 1) {
    rect(all, 2, 1, 1, 1, 'b-body');
    rect(all, 2, 0, 1, 1, 'b-tip');
    rect(all, 9, 1, 1, 1, 'b-body');
    rect(all, 9, 0, 1, 1, 'b-tip');
  } else {
    rect(all, 4, 1, 4, 1, 'b-acc');
    rect(all, 5, 0, 2, 1, 'b-tip');
  }

  rect(all, 1, 2, 10, 6, 'b-head');
  rect(all, 0, 4, 1, 2, 'b-acc');
  rect(all, 11, 4, 1, 2, 'b-acc');
  drawEyes(group(all, 'b-eyes'), mood);
  drawMouth(all, mood);

  rect(all, 2, 8, 8, 3, 'b-body');
  rect(all, 5, 9, 2, 1, 'b-lamp');
  rect(group(all, 'b-armL'), 0, 8, 2, 2, 'b-acc');
  rect(group(all, 'b-armR'), 10, 8, 2, 2, 'b-acc');
  rect(all, 3, 11, 2, 1, 'b-acc');
  rect(all, 7, 11, 2, 1, 'b-acc');

  if (mood === 'done') {
    rect(svg, 0, 1, 1, 1, 'b-spark');
    rect(svg, 11, 0, 1, 1, 'b-spark b-spark--late');
  }
  return svg;
}

export function typingDots() {
  const wrap = document.createElement('span');
  wrap.className = 'atk-typing';
  for (let i = 0; i < 3; i += 1) wrap.appendChild(document.createElement('i'));
  return wrap;
}

export function liveStamp(el, since, prior, prefix) {
  el.dataset.liveSince = String(since);
  el.dataset.livePrior = String(Math.max(0, prior || 0));
  el.dataset.livePrefix = prefix || '';
  el.textContent = (prefix || '') + fmtDuration(Math.max(0, prior || 0) + Date.now() - since);
}

export function agentStatusEl(ticket) {
  const mood = botMood(ticket.state);
  const line = document.createElement('div');
  line.className = 'atk-agent-line';
  line.dataset.mood = mood;
  const text = document.createElement('span');
  text.className = 'atk-agent-text';
  text.textContent = agentLine(ticket);
  line.appendChild(text);
  if (mood === 'active') line.appendChild(typingDots());
  const time = document.createElement('span');
  time.className = 'atk-agent-time';
  if (mood === 'active' || mood === 'waiting' || mood === 'idle') {
    liveStamp(time, lastChangeAt(ticket), 0, ' \u00b7 ');
  } else {
    time.textContent = ' \u00b7 ' + timeAgo(ticket.updatedAt);
  }
  line.appendChild(time);
  return line;
}

export function startLiveTicker(root) {
  tickRoot = root;
  if (timer) return;
  timer = setInterval(() => {
    if (!tickRoot || !tickRoot.isConnected) {
      clearInterval(timer);
      timer = null;
      return;
    }
    const now = Date.now();
    for (const el of tickRoot.querySelectorAll('[data-live-since]')) {
      const since = Number(el.dataset.liveSince);
      const prior = Number(el.dataset.livePrior || 0);
      if (!Number.isFinite(since)) continue;
      el.textContent = (el.dataset.livePrefix || '') + fmtDuration(prior + now - since);
    }
  }, 1000);
}