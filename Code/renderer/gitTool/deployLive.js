const CSS_ID = 'gitDeployLiveSheet';
const STORE_KEY = 'helpertool-deploy-live';
const PARTITION = 'deploy-live';
const SLOW_MS = 8000;
const BLANK_CHECK_MS = 2500;
const ROLES = { frontend: 'Frontend', backend: 'Backend' };
const HAS_CONTENT = "(() => { const b = document.body; return !!b && (b.innerText.trim().length > 0 || !!b.querySelector('img,svg,canvas,video,iframe,input,button')); })()";

const TEMPLATE =
  '<div class="dp-live-head">' +
    '<button type="button" class="dp-btn" data-live="back">Categories</button>' +
    '<button type="button" class="dp-btn" data-live="role" data-role="frontend">Frontend</button>' +
    '<button type="button" class="dp-btn" data-live="role" data-role="backend">Backend</button>' +
    '<span class="dp-live-gap"></span>' +
    '<button type="button" class="dp-btn" data-live="dashboards">Dashboards</button>' +
  '</div>' +
  '<div class="dp-live-bar">' +
    '<input class="dp-input dp-live-url" type="text" spellcheck="false" autocomplete="off">' +
    '<button type="button" class="dp-btn dp-primary" data-live="check">Check</button>' +
    '<button type="button" class="dp-btn" data-live="external">Open in browser</button>' +
  '</div>' +
  '<div class="dp-live-status">' +
    '<span class="dp-live-pill"></span>' +
    '<span class="dp-live-detail"></span>' +
    '<span class="dp-live-note"></span>' +
  '</div>' +
  '<div class="dp-live-screen">' +
    '<div class="dp-live-cover"></div>' +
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

function savedUrl(repoPath, role) {
  const entry = readStore()[repoKey(repoPath)];
  return entry && entry[role] ? entry[role] : '';
}

function saveUrl(repoPath, role, url) {
  const all = readStore();
  const key = repoKey(repoPath);
  all[key] = Object.assign({}, all[key], { [role]: url });
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(all));
  } catch (_) {}
}

function normalize(raw) {
  const value = String(raw || '').trim();
  if (!value || /\s/.test(value)) return '';
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(value);
  const full = /^https?:\/\//i.test(value) ? value : (local ? 'http://' : 'https://') + value;
  try {
    return new URL(full).toString();
  } catch (_) {
    return '';
  }
}

function describe(result) {
  if (!result.reached) return { tone: 'down', label: 'Down', detail: result.error };
  const detail = result.status + ' ' + result.statusText + ' - ' + result.ms + ' ms' + (result.type ? ' - ' + result.type : '');
  if (result.status >= 500) return { tone: 'down', label: 'Down (server error)', detail };
  if (result.status === 401 || result.status === 403) return { tone: 'warn', label: 'Responding (protected)', detail };
  if (result.status >= 400) return { tone: 'warn', label: 'Responding', detail };
  return { tone: 'ok', label: 'Up', detail };
}

export function mountLive(container, options) {
  ensureCss();
  const el = document.createElement('div');
  el.className = 'dp-live';
  el.innerHTML = TEMPLATE;
  container.replaceChildren(el);

  const input = el.querySelector('.dp-live-url');
  const pill = el.querySelector('.dp-live-pill');
  const detail = el.querySelector('.dp-live-detail');
  const note = el.querySelector('.dp-live-note');
  const screen = el.querySelector('.dp-live-screen');
  const cover = el.querySelector('.dp-live-cover');
  let role = options.role;
  let view = null;
  let run = 0;
  let slowTimer = 0;

  const setStatus = (tone, label, text) => {
    pill.className = 'dp-live-pill ' + tone;
    pill.textContent = label;
    detail.textContent = text || '';
  };

  const setCover = (message) => {
    cover.textContent = message;
    cover.hidden = !message;
  };

  const dropView = () => {
    if (view) view.remove();
    view = null;
    note.textContent = '';
  };

  const showPage = (url, id) => {
    dropView();
    const wv = document.createElement('webview');
    wv.setAttribute('partition', PARTITION);
    wv.setAttribute('src', url);
    wv.addEventListener('did-stop-loading', () => {
      setTimeout(() => {
        if (id !== run || !wv.isConnected) return;
        wv.executeJavaScript(HAS_CONTENT).then((hasContent) => {
          if (id !== run) return;
          note.textContent = hasContent ? '' : (role === 'backend' ? 'Empty response body' : 'The page shows nothing visible');
        }).catch(() => {});
      }, BLANK_CHECK_MS);
    });
    screen.append(wv);
    view = wv;
  };

  const check = async () => {
    const url = normalize(input.value);
    if (!url) {
      setStatus('warn', 'Invalid URL', 'Paste the root link, for example https://my-app.vercel.app');
      return;
    }
    const id = ++run;
    input.value = url;
    saveUrl(options.repoPath, role, url);
    dropView();
    setCover('Checking...');
    setStatus('', 'Checking', url);
    clearTimeout(slowTimer);
    slowTimer = setTimeout(() => {
      if (id === run) setCover('Still waiting. A sleeping free instance can take about a minute to wake up.');
    }, SLOW_MS);

    let result;
    try {
      if (!window.deployProbeAPI) throw new Error('Restart the app once to enable the live check');
      result = await window.deployProbeAPI.probe(url);
    } catch (err) {
      result = { reached: false, error: err.message };
    }
    if (id !== run || !el.isConnected) return;
    clearTimeout(slowTimer);

    const info = describe(result);
    setStatus(info.tone, info.label, info.detail + ' - checked ' + new Date().toLocaleTimeString());
    if (!result.reached) {
      setCover('Cannot reach ' + url + '\n' + result.error);
      return;
    }
    setCover('');
    showPage(url, id);
  };

  const selectRole = (next) => {
    role = next;
    run += 1;
    clearTimeout(slowTimer);
    dropView();
    el.querySelectorAll('[data-live="role"]').forEach((b) => b.classList.toggle('dp-primary', b.dataset.role === role));
    input.placeholder = 'Paste the ' + ROLES[role].toLowerCase() + ' URL (Vercel, Render, ...)';
    input.value = savedUrl(options.repoPath, role);
    setStatus('', 'Not checked', '');
    setCover('Paste a URL and press Check to see what it returns.');
    if (input.value) check();
    else input.focus();
  };

  el.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-live]');
    if (!btn) return;
    const act = btn.dataset.live;
    if (act === 'check') check();
    else if (act === 'role') selectRole(btn.dataset.role);
    else if (act === 'back') options.onBack();
    else if (act === 'dashboards') options.onDashboards(role);
    else if (act === 'external') {
      const url = normalize(input.value);
      if (url) window.electronAPI.openExternal(url);
    }
  });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') check();
  });

  selectRole(role);
}