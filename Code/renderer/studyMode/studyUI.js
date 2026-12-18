import { ROLES, getTopic } from './studyCurriculum.js';
let _escCap = null;

const LS_KEY = 'bpStudyLearned';

let _root = null;
let _observer = null;
let _state = { screen: 'roles', roleId: null, levelId: null, topicId: null };

function _esc(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function _loadLearned() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch (_) {
    return new Set();
  }
}

function _saveLearned(set) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(Array.from(set)));
  } catch (_) {}
}

function _ensureStyles() {
  if (document.getElementById('bpStudyCss')) return;
  const link = document.createElement('link');
  link.id = 'bpStudyCss';
  link.rel = 'stylesheet';
  link.href = new URL('../styles/study-mode.css', import.meta.url).href;
  document.head.appendChild(link);
}

export function isStudyOpen() {
  return !!_root;
}

export function openStudy(host) {
  if (_root || !host) return;
  _ensureStyles();
  _root = document.createElement('div');
  _root.className = 'sm-root';
  host.appendChild(_root);
  _root.addEventListener('click', _onClick);
  _state = { screen: 'roles', roleId: null, levelId: null, topicId: null };
  _render();
  _escCap = (e) => {
    if (e.key !== 'Escape' || !_root) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    studyBack();
  };
  window.addEventListener('keydown', _escCap, true);
  const panel = host.closest('.bp-overlay, .rl-overlay') || (host.matches('.bp-overlay, .rl-overlay') ? host : null);
  if (panel) {
    _observer = new MutationObserver(() => {
      if (!panel.classList.contains('open')) closeStudy();
    });
    _observer.observe(panel, { attributes: true, attributeFilter: ['class'] });
  }
}

export function closeStudy() {
  if (_observer) { _observer.disconnect(); _observer = null; }
  if (_escCap) {
    window.removeEventListener('keydown', _escCap, true);
    _escCap = null;
  }
  if (_root) {
    _root.removeEventListener('click', _onClick);
    if (_root.parentNode) _root.parentNode.removeChild(_root);
    _root = null;
  }
}

export function studyBack() {
  if (!_root) return false;
  if (_state.screen === 'topic') _state.screen = 'topics';
  else if (_state.screen === 'topics') _state.screen = 'levels';
  else if (_state.screen === 'levels') _state.screen = 'roles';
  else { closeStudy(); return true; }
  _render();
  return true;
}

function _role() {
  return ROLES.find(r => r.id === _state.roleId) || null;
}

function _level() {
  const role = _role();
  if (!role) return null;
  return role.levels.find(l => l.id === _state.levelId) || null;
}

function _levelTopicIds(level) {
  const ids = [];
  for (const g of level.groups) {
    for (const t of g.topics) {
      if (typeof t === 'string') ids.push(t);
    }
  }
  return ids;
}

function _levelOutlineCount(level) {
  let n = 0;
  for (const g of level.groups) {
    for (const t of g.topics) {
      if (typeof t !== 'string') n++;
    }
  }
  return n;
}

function _roleTopicIds(role) {
  const set = new Set();
  for (const l of role.levels) {
    for (const id of _levelTopicIds(l)) set.add(id);
  }
  return Array.from(set);
}

function _onClick(e) {
  const el = e.target.closest('[data-act]');
  if (!el || !_root || !_root.contains(el)) return;
  const act = el.dataset.act;

  if (act === 'exit') { closeStudy(); return; }
  if (act === 'back') { studyBack(); return; }
  if (act === 'crumb') {
    const to = el.dataset.to;
    if (to === 'roles') _state = { screen: 'roles', roleId: null, levelId: null, topicId: null };
    else if (to === 'levels') _state = { screen: 'levels', roleId: _state.roleId, levelId: null, topicId: null };
    else if (to === 'topics') _state = { screen: 'topics', roleId: _state.roleId, levelId: _state.levelId, topicId: null };
    _render();
    return;
  }
  if (act === 'role') {
    _state = { screen: 'levels', roleId: el.dataset.id, levelId: null, topicId: null };
    _render();
    return;
  }
  if (act === 'level') {
    _state.screen = 'topics';
    _state.levelId = el.dataset.id;
    _render();
    return;
  }
  if (act === 'topic') {
    _state.screen = 'topic';
    _state.topicId = el.dataset.id;
    _render();
    return;
  }
  if (act === 'qa') {
    const box = el.closest('.sm-qa');
    if (box) box.classList.toggle('open');
    return;
  }
  if (act === 'learned') {
    const id = el.dataset.id;
    const set = _loadLearned();
    if (set.has(id)) set.delete(id); else set.add(id);
    _saveLearned(set);
    const on = set.has(id);
    el.classList.toggle('on', on);
    el.textContent = on ? 'Learned \u2713' : 'Mark as learned';
  }
}

function _render() {
  if (!_root) return;
  let body = '';
  if (_state.screen === 'roles') body = _renderRoles();
  else if (_state.screen === 'levels') body = _renderLevels();
  else if (_state.screen === 'topics') body = _renderTopics();
  else body = _renderTopic();
  _root.innerHTML = _renderHeader() + '<div class="sm-body" id="smBody">' + body + '</div>';
  const b = _root.querySelector('#smBody');
  if (b) b.scrollTop = 0;
}

function _renderHeader() {
  const crumbs = ['<button class="sm-crumb" data-act="crumb" data-to="roles">Study Mode</button>'];
  const role = _role();
  const level = _level();
  if (role && _state.screen !== 'roles') {
    crumbs.push('<span class="sm-sep">/</span><button class="sm-crumb" data-act="crumb" data-to="levels">' + _esc(role.name) + '</button>');
  }
  if (level && (_state.screen === 'topics' || _state.screen === 'topic')) {
    crumbs.push('<span class="sm-sep">/</span><button class="sm-crumb" data-act="crumb" data-to="topics">' + _esc(level.name) + '</button>');
  }
  if (_state.screen === 'topic') {
    const t = getTopic(_state.topicId);
    if (t) crumbs.push('<span class="sm-sep">/</span><span class="sm-crumb current">' + _esc(t.name) + '</span>');
  }
  return '<div class="sm-header">'
    + '<button class="sm-back" data-act="back" title="Back (Esc)">&larr; Back</button>'
    + '<div class="sm-crumbs">' + crumbs.join('') + '</div>'
    + '<button class="sm-exit" data-act="exit" title="Leave Study Mode">&#10005;</button>'
    + '</div>';
}

function _renderRoles() {
  const learned = _loadLearned();
  let html = '<div class="sm-hero"><h1>What do you want to learn?</h1><p>Pick a role. Each level lists what a person in that role should know, and every topic opens into a full lesson.</p></div>';
  html += '<div class="sm-grid">';
  ROLES.forEach((r, i) => {
    const ids = _roleTopicIds(r);
    const done = ids.filter(id => learned.has(id)).length;
    html += '<button class="sm-card c' + (i % 5) + '" data-act="role" data-id="' + _esc(r.id) + '">'
      + '<div class="sm-card-title">' + _esc(r.name) + '</div>'
      + '<div class="sm-card-desc">' + _esc(r.blurb) + '</div>'
      + '<div class="sm-card-foot"><span>' + r.levels.length + ' levels</span><span>' + done + '/' + ids.length + ' lessons learned</span></div>'
      + '</button>';
  });
  html += '</div>';
  return html;
}

function _renderLevels() {
  const role = _role();
  if (!role) return '';
  const learned = _loadLearned();
  let html = '<div class="sm-hero"><h1>' + _esc(role.name) + '</h1><p>' + _esc(role.blurb) + ' Choose your level.</p></div>';
  html += '<div class="sm-grid">';
  role.levels.forEach((l, i) => {
    const ids = _levelTopicIds(l);
    const done = ids.filter(id => learned.has(id)).length;
    const pct = ids.length ? Math.round((done / ids.length) * 100) : 0;
    html += '<button class="sm-card c' + (i % 5) + '" data-act="level" data-id="' + _esc(l.id) + '">'
      + '<div class="sm-card-title">' + _esc(l.name) + '</div>'
      + '<div class="sm-card-desc">' + _esc(l.blurb) + '</div>'
      + '<div class="sm-progress"><div class="sm-progress-fill" style="width:' + pct + '%"></div></div>'
      + '<div class="sm-card-foot"><span>' + ids.length + ' lessons, ' + _levelOutlineCount(l) + ' outline items</span><span>' + done + ' learned</span></div>'
      + '</button>';
  });
  html += '</div>';
  return html;
}

function _renderTopics() {
  const role = _role();
  const level = _level();
  if (!role || !level) return '';
  const learned = _loadLearned();
  let html = '<div class="sm-hero"><h1>' + _esc(role.name) + ' &middot; ' + _esc(level.name) + '</h1><p>' + _esc(level.blurb) + '</p></div>';
  level.groups.forEach((g, gi) => {
    html += '<div class="sm-group"><div class="sm-group-title c' + (gi % 5) + '">' + _esc(g.name) + '</div><div class="sm-list">';
    for (const t of g.topics) {
      if (typeof t === 'string') {
        const topic = getTopic(t);
        if (!topic) continue;
        const done = learned.has(t);
        html += '<button class="sm-item' + (done ? ' done' : '') + '" data-act="topic" data-id="' + _esc(t) + '">'
          + '<span class="sm-item-check">' + (done ? '\u2713' : '') + '</span>'
          + '<span class="sm-item-main"><span class="sm-item-name">' + _esc(topic.name) + '</span>'
          + '<span class="sm-item-desc">' + _esc(topic.short || topic.summary) + '</span></span>'
          + '<span class="sm-item-go">Open &rarr;</span></button>';
      } else {
        html += '<div class="sm-item outline"><span class="sm-item-check"></span>'
          + '<span class="sm-item-main"><span class="sm-item-name">' + _esc(t.n) + '</span>'
          + '<span class="sm-item-desc">' + _esc(t.d) + '</span></span>'
          + '<span class="sm-item-badge">outline</span></div>';
      }
    }
    html += '</div></div>';
  });
  return html;
}

function _box(b, i) {
  return '<div class="sm-box c' + (i % 5) + '"><div class="sm-box-t">' + _esc(b.t) + '</div>'
    + (b.s ? '<div class="sm-box-s">' + _esc(b.s) + '</div>' : '') + '</div>';
}

function _renderVisual(v) {
  const cap = v.cap ? '<figcaption class="sm-vis-cap">' + _esc(v.cap) + '</figcaption>' : '';
  let body = '';
  if (v.type === 'flow') {
    body = '<div class="sm-flow">' + v.steps.map((s, i) => (i ? '<span class="sm-arrow"></span>' : '') + _box(s, i)).join('') + '</div>';
  } else if (v.type === 'layers') {
    const sep = v.dir === 'none' ? '' : '<span class="sm-arrow down"></span>';
    body = '<div class="sm-layers">' + v.layers.map((s, i) => (i ? sep : '') + _box(s, i)).join('') + '</div>';
  } else if (v.type === 'fan') {
    body = '<div class="sm-fan"><div class="sm-fan-top">' + _box(v.top, 0) + '</div><div class="sm-fan-stem"></div>'
      + '<div class="sm-fan-row">' + v.items.map((s, i) => '<div class="sm-fan-item">' + _box(s, i + 1) + '</div>').join('') + '</div></div>';
  } else if (v.type === 'compare') {
    const col = (c, cls) => '<div class="sm-cmp-col ' + cls + '"><div class="sm-cmp-title">' + _esc(c.title) + '</div><ul>'
      + c.items.map(x => '<li>' + _esc(x) + '</li>').join('') + '</ul></div>';
    body = '<div class="sm-cmp">' + col(v.left, 'c0') + col(v.right, 'c1') + '</div>';
  } else if (v.type === 'bars') {
    body = '<div class="sm-bars">' + v.items.map((s, i) => '<div class="sm-bar-row"><span class="sm-bar-label">' + _esc(s.t) + '</span>'
      + '<span class="sm-bar-track"><span class="sm-bar-fill c' + (i % 5) + '" style="width:' + Number(s.w) + '%"></span></span>'
      + '<span class="sm-bar-note">' + _esc(s.s || '') + '</span></div>').join('') + '</div>';
  }
  return '<figure class="sm-vis">' + cap + body + '</figure>';
}

function _list(items) {
  return '<ul class="sm-ul">' + items.map(x => '<li>' + _esc(x) + '</li>').join('') + '</ul>';
}

function _renderTopic() {
  const t = getTopic(_state.topicId);
  if (!t) return '<div class="sm-empty">Topic not found.</div>';
  const learned = _loadLearned().has(t.id);
  let html = '<div class="sm-topic">';
  html += '<div class="sm-topic-head"><div class="sm-kicker">' + _esc(t.area) + '</div><h1>' + _esc(t.name) + '</h1>'
    + '<p class="sm-summary">' + _esc(t.summary) + '</p>'
    + '<button class="sm-learned' + (learned ? ' on' : '') + '" data-act="learned" data-id="' + _esc(t.id) + '">'
    + (learned ? 'Learned \u2713' : 'Mark as learned') + '</button></div>';

  if (t.visuals && t.visuals.length) {
    html += '<section class="sm-sec"><h2>Visual explanation</h2>' + t.visuals.map(_renderVisual).join('') + '</section>';
  }
  if (t.ideas && t.ideas.length) {
    html += '<section class="sm-sec"><h2>Key ideas</h2>' + _list(t.ideas) + '</section>';
  }
  if ((t.usedWhen && t.usedWhen.length) || (t.avoidWhen && t.avoidWhen.length)) {
    html += '<section class="sm-sec sm-two">';
    if (t.usedWhen && t.usedWhen.length) html += '<div class="sm-panel good"><h3>Used when</h3>' + _list(t.usedWhen) + '</div>';
    if (t.avoidWhen && t.avoidWhen.length) html += '<div class="sm-panel warn"><h3>Avoid or hold off when</h3>' + _list(t.avoidWhen) + '</div>';
    html += '</section>';
  }
  if (t.qa && t.qa.length) {
    html += '<section class="sm-sec"><h2>Questions to test yourself (click to reveal)</h2>';
    for (const item of t.qa) {
      html += '<div class="sm-qa"><button class="sm-q" data-act="qa"><span class="sm-q-mark">?</span><span>' + _esc(item.q) + '</span><span class="sm-q-caret"></span></button>'
        + '<div class="sm-a">' + _esc(item.a) + '</div></div>';
    }
    html += '</section>';
  }
  if (t.pitfalls && t.pitfalls.length) {
    html += '<section class="sm-sec"><h2>Common pitfalls</h2>' + _list(t.pitfalls) + '</section>';
  }
  html += '</div>';
  return html;
}