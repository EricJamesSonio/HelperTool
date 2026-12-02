const ALL_SERVICES = [
  { id: 'worker',          label: 'Worker Process',       group: 'Core' },
  { id: 'database',        label: 'Database Init',        group: 'Core' },
  { id: 'symbolIndexer',   label: 'Symbol Indexer',       group: 'Core' },
  { id: 'profileSync',     label: 'Profile Commit Sync',  group: 'Profile' },
  { id: 'profileWatcher',  label: 'Profile File Watcher', group: 'Profile' },
  { id: 'prefetchProfile', label: 'Prefetch: Profile',    group: 'Prefetch' },
];

const PROFILE_SERVICE_IDS = ['profileSync', 'profileWatcher', 'prefetchProfile'];
const INDEXER_FLAGS = ['symbolIndex', 'codebbaseChat', 'codebaseMap', 'graphify'];

let _services = ALL_SERVICES.slice();

const state = {
  open: false,
  services: {},
  autoOpened: false,
};

let _overlay = null;
let _modalBody = null;
let _footer = null;
let _navBtn = null;

function _esc(s) { return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

const GEAR_PATHS = '<circle cx="10" cy="10" r="3"/><path d="M10 1v2M10 17v2M1 10h2M17 10h2M3.93 3.93l1.41 1.41M14.66 14.66l1.41 1.41M3.93 16.07l1.41-1.41M14.66 5.34l1.41-1.41"/>';

// All status icons share one 16x16 grid and the same outer circle size,
// so rows line up. Marks are centered on (8, 8).
const _statusIcons = {
  idle:
    '<svg class="st-svg st-svg-idle" viewBox="0 0 16 16" width="16" height="16" fill="none">' +
    '<circle class="st-ring" cx="8" cy="8" r="5.75" stroke-width="1.5"/></svg>',
  running:
    '<svg class="st-svg st-svg-running st-spinner" viewBox="0 0 16 16" width="16" height="16" fill="none">' +
    '<circle class="st-ring-faint" cx="8" cy="8" r="5.75" stroke-width="1.75"/>' +
    '<path class="st-arc" d="M8 2.25a5.75 5.75 0 0 1 5.75 5.75" stroke-width="1.75" stroke-linecap="round"/></svg>',
  done:
    '<svg class="st-svg st-svg-done" viewBox="0 0 16 16" width="16" height="16" fill="none">' +
    '<circle class="st-disc" cx="8" cy="8" r="6.5"/>' +
    '<path class="st-mark" d="M5.2 8.1l1.9 1.9 3.7-3.8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  failed:
    '<svg class="st-svg st-svg-failed" viewBox="0 0 16 16" width="16" height="16" fill="none">' +
    '<circle class="st-disc" cx="8" cy="8" r="6.5"/>' +
    '<path class="st-mark" d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" stroke-width="1.6" stroke-linecap="round"/></svg>',
};

const _badgeIcons = {
  running:
    '<svg class="st-badge-spin" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round">' +
    '<path d="M8 2.5a5.5 5.5 0 0 1 5.5 5.5"/></svg>',
  done:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3.6 8.2l3 3 5.8-6"/></svg>',
  failed:
    '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round">' +
    '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>',
};

async function _visibleServices() {
  let feats = null;
  try {
    feats = await window.electronAPI.featuresGet();
  } catch (_) {
    feats = null;
  }
  if (!feats) return ALL_SERVICES.slice();
  const profileOn = feats.profileTool !== false;
  const indexerOn = INDEXER_FLAGS.some((id) => feats[id] !== false);
  return ALL_SERVICES.filter((s) => {
    if (PROFILE_SERVICE_IDS.includes(s.id)) return profileOn;
    if (s.id === 'symbolIndexer') return indexerOn;
    return true;
  });
}

function _buildModal() {
  _overlay = document.createElement('div');
  _overlay.className = 'st-overlay';
  _overlay.style.display = 'none';

  const groups = {};
  for (const s of _services) {
    if (!groups[s.group]) groups[s.group] = [];
    groups[s.group].push(s);
  }

  let bodyHtml = '';
  for (const [groupName, svcs] of Object.entries(groups)) {
    bodyHtml += `<div class="st-group"><div class="st-group-title">${_esc(groupName)}</div>`;
    for (const s of svcs) {
      bodyHtml += `<div class="st-row st-row-idle" id="st-row-${s.id}">
        <span class="st-icon">${_statusIcons.idle}</span>
        <span class="st-label">${_esc(s.label)}</span>
        <span class="st-status-text"></span>
      </div>`;
    }
    bodyHtml += '</div>';
  }

  _overlay.innerHTML = `
    <div class="st-modal">
      <div class="st-modal-header">
        <span class="st-modal-title"><svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${GEAR_PATHS}</svg> Background Services</span>
        <button class="st-modal-close" id="stCloseBtn" title="Close"><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M5 5l10 10M15 5L5 15"/></svg></button>
      </div>
      <div class="st-modal-body" id="stModalBody">${bodyHtml}</div>
      <div class="st-footer" id="stFooter">0 / ${_services.length} complete</div>
    </div>
  `;

  _modalBody = _overlay.querySelector('#stModalBody');
  _footer = _overlay.querySelector('#stFooter');

  _overlay.querySelector('#stCloseBtn').addEventListener('click', close);
  _overlay.addEventListener('click', (e) => { if (e.target === _overlay) close(); });

  document.body.appendChild(_overlay);
}

function _buildNavBtn() {
  const container = document.querySelector('.navbar-section.right');
  if (!container) return;
  const btn = document.createElement('button');
  btn.id = 'stNavBtn';
  btn.className = 'tool-btn';
  btn.title = 'Background Services';
  btn.innerHTML =
    `<svg class="st-nav-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${GEAR_PATHS}</svg>` +
    '<span class="st-nav-badge" id="stNavBadge"></span>';
  btn.addEventListener('click', toggle);
  container.insertBefore(btn, container.firstChild);
  _navBtn = btn;
}

export function open() {
  if (_overlay) _overlay.style.display = '';
  state.open = true;
}

export function close() {
  if (_overlay) _overlay.style.display = 'none';
  state.open = false;
}

export function toggle() {
  if (state.open) close();
  else open();
}

function _updateServiceRow(id) {
  const row = document.getElementById('st-row-' + id);
  if (!row) return;
  const s = state.services[id] || { status: 'idle', detail: '' };
  row.className = 'st-row st-row-' + s.status;
  const icon = row.querySelector('.st-icon');
  if (icon) icon.innerHTML = _statusIcons[s.status] || _statusIcons.idle;
  const detail = row.querySelector('.st-status-text');
  if (detail) {
    if (s.status === 'failed' && s.detail) {
      detail.textContent = s.detail;
    } else if (s.status === 'done') {
      detail.textContent = 'Done';
    } else if (s.status === 'running') {
      detail.textContent = s.detail || 'Running...';
    } else {
      detail.textContent = '';
    }
  }
}

function _updateNavBtn() {
  if (!_navBtn) return;
  const badge = document.getElementById('stNavBadge');
  if (!badge) return;
  const counts = { running: 0, idle: 0, done: 0, failed: 0 };
  for (const s of _services) {
    const st = state.services[s.id]?.status || 'idle';
    counts[st]++;
  }
  let key = '';
  if (counts.running > 0) key = 'running';
  else if (counts.failed > 0) key = 'failed';
  else if (counts.done > 0) key = 'done';

  badge.className = key ? 'st-nav-badge ' + key : 'st-nav-badge';
  badge.innerHTML = key ? _badgeIcons[key] : '';
  _navBtn.dataset.state = key || 'idle';
}

function _updateSummary() {
  if (!_footer) return;
  const done = _services.filter(s => {
    const st = state.services[s.id]?.status;
    return st === 'done' || st === 'failed';
  }).length;
  _footer.textContent = `${done} / ${_services.length} complete`;
}

function _allSettled() {
  return _services.every(s => {
    const st = state.services[s.id]?.status;
    return st === 'done' || st === 'failed';
  });
}

export async function init() {
  _services = await _visibleServices();
  _buildModal();
  _buildNavBtn();

  try {
    const all = await window.serviceTrackerAPI.getAll();
    console.log('[ServiceTracker] init: getAll returned', JSON.stringify(all));
    state.services = all || {};
  } catch (err) {
    console.error('[ServiceTracker] init: getAll failed', err);
  }

  for (const s of _services) {
    _updateServiceRow(s.id);
  }
  _updateNavBtn();
  _updateSummary();

  window.serviceTrackerAPI.onUpdate((data) => {
    state.services[data.id] = {
      status: data.status,
      detail: data.detail,
      ts: Date.now(),
    };
    _updateServiceRow(data.id);
    _updateNavBtn();
    _updateSummary();

    if (_allSettled()) {
      setTimeout(() => {
        if (_allSettled() && state.autoOpened) close();
      }, 3000);
    }
  });
}