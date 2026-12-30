const CSS_ID = 'gitDeployLiveSheet';
const STORE_KEY = 'helpertool-deploy-live';
const PARTITION = 'deploy-live';
const SLOW_MS = 8000;
const MAX_LOGS = 300;
const HINTS = {
  database: 'postgres://, mysql://, mongodb://, redis:// or https:// link',
  frontend: 'Frontend URL (Vercel, Netlify, ...)',
  backend: 'Backend URL (Render, Railway, ...)',
};

const TEMPLATE =
  '<div class="dp-live-head">' +
    '<button type="button" class="dp-btn" data-live="back">Categories</button>' +
    '<span class="dp-live-roles"></span>' +
    '<span class="dp-live-gap"></span>' +
    '<button type="button" class="dp-btn" data-live="provider">Provider</button>' +
  '</div>' +
  '<div class="dp-live-bar">' +
    '<input class="dp-input dp-live-url" type="text" spellcheck="false" autocomplete="off">' +
    '<button type="button" class="dp-btn dp-primary" data-live="check">Check</button>' +
    '<button type="button" class="dp-btn" data-live="external">Open in browser</button>' +
  '</div>' +
  '<div class="dp-live-body">' +
    '<div class="dp-live-screen"><div class="dp-live-cover"></div></div>' +
    '<aside class="dp-live-side">' +
      '<section class="dp-live-card dp-live-summary">' +
        '<div class="dp-live-provider"></div>' +
        '<span class="dp-live-pill"></span>' +
      '</section>' +
      '<section class="dp-live-card">' +
        '<div class="dp-live-title">Details</div>' +
        '<dl class="dp-live-details"></dl>' +
      '</section>' +
      '<section class="dp-live-card dp-live-logbox">' +
        '<div class="dp-live-title">Logs</div>' +
        '<div class="dp-live-logs"></div>' +
      '</section>' +
      '<div class="dp-live-foot">' +
        '<button type="button" class="dp-btn dp-primary" data-live="copy">Copy logs</button>' +
        '<button type="button" class="dp-btn" data-live="clear">Clear</button>' +
      '</div>' +
    '</aside>' +
  '</div>';

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const link = document.createElement('link');
  link.id = CSS_ID;
  link.rel = 'stylesheet';
  link.href = 'styles/deploy-live.css';
  document.head.append(link);
}

function repoKey(path) {
  return String(path || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function readStore() {
  try {
    return JSON.parse(localStorage.getItem(STORE_KEY) || '{}') || {};
  } catch (_) {
    return {};
  }
}

function readSaved(repoPath, role) {
  const entry = readStore()[repoKey(repoPath)];
  return entry && entry[role] ? entry[role] : '';
}

function writeSaved(repoPath, role, value) {
  const all = readStore();
  const key = repoKey(repoPath);
  all[key] = Object.assign({}, all[key], { [role]: value });
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(all));
  } catch (_) {}
}

export function hasSaved(repoPath, role) {
  return !!readSaved(repoPath, role);
}

export function mountLive(container, options) {
  ensureCss();
  const el = document.createElement('div');
  el.className = 'dp-live';
  el.innerHTML = TEMPLATE;
  container.replaceChildren(el);

  const q = (selector) => el.querySelector(selector);
  const input = q('.dp-live-url');
  const pill = q('.dp-live-pill');
  const providerEl = q('.dp-live-provider');
  const detailsEl = q('.dp-live-details');
  const logsEl = q('.dp-live-logs');
  const screen = q('.dp-live-screen');
  const cover = q('.dp-live-cover');
  const rolesEl = q('.dp-live-roles');
  let role = options.role;
  let secret = null;
  let view = null;
  let logs = [];
  let facts = [];
  let shownTarget = '';
  let run = 0;
  let slowTimer = 0;

  const roleLabel = () => {
    const item = options.roles.find((r) => r.key === role);
    return item ? item.label : role;
  };

  const addLog = (level, text) => {
    const time = new Date().toLocaleTimeString();
    logs.push('[' + time + '] ' + level.toUpperCase() + ' ' + text);
    const line = document.createElement('div');
    line.className = 'dp-live-line ' + level;
    const stamp = document.createElement('span');
    stamp.className = 'dp-live-time';
    stamp.textContent = time;
    const message = document.createElement('span');
    message.textContent = text;
    line.append(stamp, message);
    logsEl.append(line);
    if (logs.length > MAX_LOGS) {
      logs.shift();
      logsEl.firstElementChild.remove();
    }
    logsEl.scrollTop = logsEl.scrollHeight;
  };

  const clearLogs = () => {
    logs = [];
    logsEl.replaceChildren();
  };

  const setStatus = (tone, label) => {
    pill.className = 'dp-live-pill ' + tone;
    pill.textContent = label;
  };

  const setDetails = (rows) => {
    facts = rows;
    detailsEl.replaceChildren();
    for (const [label, value] of rows) {
      const term = document.createElement('dt');
      term.textContent = label;
      const desc = document.createElement('dd');
      desc.textContent = value;
      detailsEl.append(term, desc);
    }
  };

  const setCover = (message) => {
    cover.textContent = message;
    cover.hidden = !message;
  };

  const dropView = () => {
    if (view) view.remove();
    view = null;
  };

  const showPage = (url, id) => {
    dropView();
    const wv = document.createElement('webview');
    wv.setAttribute('partition', PARTITION);
    wv.setAttribute('src', url);
    wv.addEventListener('console-message', (e) => {
      if (id !== run) return;
      const names = ['info', 'info', 'warn', 'error'];
      const raw = typeof e.level === 'number' ? names[e.level] : e.level;
      const level = raw === 'warning' ? 'warn' : raw || 'info';
      addLog(level, 'console: ' + e.message);
    });
    wv.addEventListener('did-fail-load', (e) => {
      if (id !== run || e.errorCode === -3) return;
      addLog('error', 'Load failed: ' + e.errorDescription + ' ' + e.validatedURL);
    });
    screen.append(wv);
    view = wv;
  };

  const check = async () => {
    const typed = input.value.trim();
    if (!typed) return;
    const useSealed = !!secret && typed === secret.masked;
    const id = ++run;
    shownTarget = '';
    dropView();
    setCover('Checking...');
    setStatus('', 'Checking');
    providerEl.textContent = 'Detecting provider...';
    setDetails([['Category', roleLabel()]]);
    clearTimeout(slowTimer);
    slowTimer = setTimeout(() => {
      if (id === run) addLog('warn', 'Still waiting. A sleeping free instance can take about a minute.');
    }, SLOW_MS);

    let result;
    try {
      if (!window.deployLiveAPI) throw new Error('Restart the app once to enable the live check');
      result = await window.deployLiveAPI.check({ target: useSealed ? '' : typed, sealed: useSealed ? secret.sealed : '' });
    } catch (err) {
      result = { reached: false, tone: 'down', label: 'Failed', detail: err.message, logs: [{ level: 'error', text: err.message }] };
    }
    if (id !== run || !el.isConnected) return;
    clearTimeout(slowTimer);

    if (result.invalid) {
      setStatus('warn', 'Invalid link');
      providerEl.textContent = 'Unknown provider';
      setCover('That is not a valid link. Paste a full URL or connection string.');
      return;
    }
    const provider = result.provider;
    setStatus(result.tone, result.label);
    providerEl.textContent = provider ? provider.name : 'Unknown provider';
    setDetails([
      ['Category', roleLabel()],
      ['Detected by', provider ? provider.how : 'not detected'],
    ].concat(result.facts || [], [['Checked at', new Date().toLocaleTimeString()]]));
    for (const entry of result.logs) addLog(entry.level, entry.text);

    if (result.kind === 'db') {
      shownTarget = result.masked;
      if (result.sealed) {
        secret = { sealed: result.sealed, masked: result.masked };
        input.value = result.masked;
        writeSaved(options.repoPath, role, secret);
      }
      setCover(result.label + '\n' + result.detail);
      return;
    }
    if (result.url) {
      shownTarget = result.url;
      secret = null;
      input.value = result.url;
      writeSaved(options.repoPath, role, result.url);
    }
    if (!result.reached) {
      setCover('Cannot reach the page\n' + result.detail);
      return;
    }
    setCover('');
    showPage(result.url, id);
  };

  const selectRole = (next) => {
    role = next;
    run += 1;
    shownTarget = '';
    clearTimeout(slowTimer);
    dropView();
    clearLogs();
    rolesEl.querySelectorAll('button').forEach((b) => b.classList.toggle('dp-primary', b.dataset.role === role));
    const saved = readSaved(options.repoPath, role);
    secret = saved && typeof saved === 'object' ? saved : null;
    input.value = secret ? secret.masked : saved;
    input.placeholder = 'Paste the ' + (HINTS[role] || 'URL');
    setStatus('', 'Not checked');
    providerEl.textContent = 'No provider yet';
    setDetails([['Category', roleLabel()]]);
    setCover('Paste a link and press Check.');
    if (input.value) check();
    else input.focus();
  };

  for (const item of options.roles) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'dp-btn';
    button.dataset.live = 'role';
    button.dataset.role = item.key;
    button.textContent = item.label;
    rolesEl.append(button);
  }

  el.addEventListener('click', (e) => {
    const button = e.target.closest('[data-live]');
    if (!button) return;
    const act = button.dataset.live;
    if (act === 'check') check();
    else if (act === 'role') selectRole(button.dataset.role);
    else if (act === 'back') options.onBack();
    else if (act === 'provider') options.onProvider(role);
    else if (act === 'clear') clearLogs();
    else if (act === 'copy') {
      const header = [shownTarget, providerEl.textContent + ' - ' + pill.textContent]
        .concat(facts.map(([label, value]) => label + ': ' + value), ['']);
      navigator.clipboard.writeText(header.concat(logs).join('\n')).then(() => {
        button.textContent = 'Copied';
        setTimeout(() => {
          button.textContent = 'Copy logs';
        }, 1500);
      }).catch((err) => addLog('error', 'Copy failed: ' + err.message));
    } else if (act === 'external') {
      const value = input.value.trim();
      if (/^https?:\/\//i.test(value)) window.electronAPI.openExternal(value);
    }
  });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') check();
  });

  selectRole(role);
}