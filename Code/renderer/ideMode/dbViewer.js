import { esc } from './highlight.js';

const CSS_ID = 'ideDbCss';
const LIMITS = [50, 100, 250, 500];
let st = null;

function attr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function fmtSize(n) {
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1048576).toFixed(1) + ' MB';
}

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const link = document.createElement('link');
  link.id = CSS_ID;
  link.rel = 'stylesheet';
  link.href = './styles/ide-db.css';
  document.head.appendChild(link);
}

async function call(name, payload) {
  const api = window.ideDbAPI;
  const fn = api && api[name];
  if (!fn) return { success: false, error: 'The database service is not loaded. Fully restart the app.' };
  try {
    return await fn(payload);
  } catch (err) {
    return { success: false, error: err && err.message ? err.message : String(err) };
  }
}

function live(s) {
  return st === s && !s.dead && s.alive();
}

function toast(s, text) {
  const old = s.el.querySelector('.dbv-toast');
  if (old) old.remove();
  const t = document.createElement('div');
  t.className = 'dbv-toast';
  t.textContent = text;
  s.el.appendChild(t);
  setTimeout(() => t.remove(), 1600);
}

function cellHtml(v, r, c) {
  const pos = ' data-r="' + r + '" data-c="' + c + '"';
  if (v === null || v === undefined) return '<td class="dbv-null"' + pos + '>NULL</td>';
  if (typeof v === 'object') {
    return '<td class="dbv-blob"' + pos + ' title="' + attr(v.hex || '') + '">&lt;BLOB ' + v.blob + ' B&gt;</td>';
  }
  if (typeof v === 'number') return '<td class="dbv-num"' + pos + '>' + v + '</td>';
  const text = String(v);
  const shown = text.length > 500 ? text.slice(0, 500) + '\u2026' : text;
  return '<td' + pos + ' title="' + attr(text.slice(0, 600)) + '">' + esc(shown) + '</td>';
}

function gridHtml(s, cols, rows, o) {
  let html = '<table class="dbv-grid" data-src="' + o.src + '"><thead><tr><th class="dbv-rn">#</th>';
  cols.forEach((name, i) => {
    let arrow = '';
    if (o.sort && s.order === name) arrow = s.dir === 'asc' ? ' \u25B2' : ' \u25BC';
    const type = o.types && o.types[i] ? '<span class="dbv-ty">' + esc(o.types[i]) + '</span>' : '';
    const sortAttr = o.sort ? ' class="dbv-th" data-col="' + attr(name) + '"' : '';
    html += '<th' + sortAttr + '>' + esc(name) + type + arrow + '</th>';
  });
  html += '</tr></thead><tbody>';
  rows.forEach((row, ri) => {
    html += '<tr><td class="dbv-rn">' + (o.start + ri + 1) + '</td>';
    row.forEach((v, ci) => {
      html += cellHtml(v, ri, ci);
    });
    html += '</tr>';
  });
  return html + '</tbody></table>';
}

function msgHtml(text, err) {
  return '<div class="dbv-msg' + (err ? ' err' : '') + '">' + esc(text) + '</div>';
}

function panel(s) {
  return s.el.querySelector('.dbv-panel');
}

function renderList(s) {
  const box = s.el.querySelector('.dbv-list');
  if (!box) return;
  const f = s.tfilter.toLowerCase();
  const list = s.tables.filter((t) => !f || t.name.toLowerCase().indexOf(f) !== -1);
  const group = (type, label) => {
    const items = list.filter((t) => t.type === type);
    if (!items.length) return '';
    return '<div class="dbv-sec">' + label + '<span>' + items.length + '</span></div>' +
      items.map((t) =>
        '<div class="dbv-item' + (t.name === s.cur ? ' on' : '') + '" data-t="' + attr(t.name) + '" title="' + attr(t.name) + '">' +
          '<span class="dbv-iname">' + esc(t.name) + '</span>' +
          '<span class="dbv-icount">' + (t.rows === null ? '' : t.rows.toLocaleString()) + '</span>' +
        '</div>'
      ).join('');
  };
  const html = group('table', 'Tables') + group('view', 'Views');
  box.innerHTML = html || '<div class="dbv-none">No tables match.</div>';
}

function renderMain(s) {
  const main = s.el.querySelector('.dbv-main');
  const t = s.tables.find((x) => x.name === s.cur);
  const tabs = [['data', 'Data'], ['structure', 'Structure'], ['sql', 'SQL']];
  main.innerHTML =
    '<div class="dbv-head">' +
      '<div class="dbv-title">' + esc(s.cur) + '<span class="dbv-kind">' + (t ? t.type : '') + '</span></div>' +
      '<div class="dbv-tabs">' +
        tabs.map((x) => '<button type="button" class="dbv-tab' + (s.tab === x[0] ? ' on' : '') + '" data-tab="' + x[0] + '">' + x[1] + '</button>').join('') +
      '</div>' +
      '<span class="dbv-sp"></span>' +
      '<button type="button" class="dbv-btn" data-act="refresh">Refresh</button>' +
    '</div>' +
    '<div class="dbv-panel"></div>';
  if (s.tab === 'structure') renderStructure(s);
  else if (s.tab === 'sql') renderSql(s);
  else renderData(s);
}

function renderData(s) {
  const p = panel(s);
  p.innerHTML =
    '<div class="dbv-tool">' +
      '<input type="text" class="dbv-q" placeholder="Filter rows (searches every column)" spellcheck="false" autocomplete="off" value="' + attr(s.q) + '">' +
      '<select class="dbv-limit">' +
        LIMITS.map((n) => '<option value="' + n + '"' + (n === s.limit ? ' selected' : '') + '>' + n + ' rows</option>').join('') +
      '</select>' +
      '<span class="dbv-count"></span>' +
      '<span class="dbv-sp"></span>' +
      '<button type="button" class="dbv-btn" data-act="prev">Prev</button>' +
      '<span class="dbv-pg"></span>' +
      '<button type="button" class="dbv-btn" data-act="next">Next</button>' +
    '</div>' +
    '<div class="dbv-body"></div>';
  loadRows(s);
}

async function loadRows(s) {
  const my = ++s.seq;
  const body = s.el.querySelector('.dbv-body');
  if (!body) return;
  body.innerHTML = msgHtml('Loading...');
  const res = await call('rows', { file: s.file, table: s.cur, page: s.page, limit: s.limit, order: s.order, dir: s.dir, q: s.q });
  if (!live(s) || my !== s.seq) return;
  const box = s.el.querySelector('.dbv-body');
  if (!box) return;
  if (!res.success) {
    s.data = null;
    box.innerHTML = msgHtml(res.error || 'Cannot read this table', true);
    return;
  }
  s.data = res;
  const pages = Math.max(1, Math.ceil(res.total / res.limit));
  const count = s.el.querySelector('.dbv-count');
  const pg = s.el.querySelector('.dbv-pg');
  const prev = s.el.querySelector('[data-act="prev"]');
  const next = s.el.querySelector('[data-act="next"]');
  if (count) count.textContent = res.total.toLocaleString() + (res.total === 1 ? ' row' : ' rows') + (s.q ? ' match' : '');
  if (pg) pg.textContent = 'Page ' + (res.page + 1) + ' of ' + pages;
  if (prev) prev.disabled = res.page <= 0;
  if (next) next.disabled = res.page + 1 >= pages;
  if (!res.rows.length) {
    box.innerHTML = msgHtml(s.q ? 'No rows match this filter.' : 'This table is empty.');
    return;
  }
  box.innerHTML = '<div class="dbv-scroll">' + gridHtml(s, res.columns, res.rows, { src: 'data', start: res.page * res.limit, sort: true, types: res.types }) + '</div>';
}

async function renderStructure(s) {
  const p = panel(s);
  p.innerHTML = '<div class="dbv-body">' + msgHtml('Loading...') + '</div>';
  let meta = s.meta.get(s.cur);
  if (!meta) {
    const res = await call('schema', { file: s.file, table: s.cur });
    if (!live(s) || s.tab !== 'structure') return;
    if (!res.success) {
      panel(s).innerHTML = '<div class="dbv-body">' + msgHtml(res.error || 'Cannot read the structure', true) + '</div>';
      return;
    }
    meta = res;
    s.meta.set(s.cur, meta);
  }
  const cols = meta.columns.map((c) =>
    '<tr><td>' + esc(c.name) + '</td><td>' + esc(c.type || '') + '</td>' +
    '<td>' + (c.pk ? 'PK' + (c.pk > 1 ? ' ' + c.pk : '') : '') + '</td>' +
    '<td>' + (c.notnull ? 'NOT NULL' : '') + '</td>' +
    '<td>' + (c.dflt === null ? '' : esc(c.dflt)) + '</td></tr>'
  ).join('');
  const fks = meta.fks.length
    ? '<h4>Foreign keys</h4><div class="dbv-list-plain">' + meta.fks.map((f) => '<div>' + esc(f.from) + ' &rarr; ' + esc(f.table) + '.' + esc(f.to || '') + '</div>').join('') + '</div>'
    : '';
  const idx = meta.indexes.length
    ? '<h4>Indexes</h4>' + meta.indexes.map((i) => '<div class="dbv-idx"><b>' + esc(i.name) + '</b><pre>' + esc(i.sql) + '</pre></div>').join('')
    : '';
  panel(s).innerHTML =
    '<div class="dbv-body"><div class="dbv-scroll dbv-struct">' +
      '<h4>Columns</h4>' +
      '<table class="dbv-grid"><thead><tr><th>Name</th><th>Type</th><th>Key</th><th>Null</th><th>Default</th></tr></thead><tbody>' + cols + '</tbody></table>' +
      fks + idx +
      '<h4>Definition</h4><pre class="dbv-pre">' + esc(meta.sql || '') + '</pre>' +
    '</div></div>';
}

function renderSql(s) {
  const p = panel(s);
  p.innerHTML =
    '<div class="dbv-tool">' +
      '<span class="dbv-hint">Read-only: SELECT, WITH, PRAGMA, EXPLAIN. Ctrl+Enter runs the query.</span>' +
      '<span class="dbv-sp"></span>' +
      '<button type="button" class="dbv-btn primary" data-act="run">Run</button>' +
    '</div>' +
    '<textarea class="dbv-sql" spellcheck="false">' + esc(s.sql) + '</textarea>' +
    '<div class="dbv-body dbv-result"></div>';
  showSqlResult(s);
}

function showSqlResult(s) {
  const box = s.el.querySelector('.dbv-result');
  if (!box) return;
  const r = s.sqlRes;
  if (!r) {
    box.innerHTML = msgHtml('Run a query to see the result here.');
    return;
  }
  if (r.error) {
    box.innerHTML = msgHtml(r.error, true);
    return;
  }
  const note = r.rows.length.toLocaleString() + ' row' + (r.rows.length === 1 ? '' : 's') + ' in ' + r.ms + ' ms' + (r.truncated ? ' (showing the first 1000)' : '');
  if (!r.columns.length) {
    box.innerHTML = '<div class="dbv-note">' + esc(note) + '</div>' + msgHtml('The query returned no rows.');
    return;
  }
  box.innerHTML = '<div class="dbv-note">' + esc(note) + '</div><div class="dbv-scroll">' + gridHtml(s, r.columns, r.rows, { src: 'sql', start: 0, sort: false }) + '</div>';
}

async function runSql(s) {
  const ta = s.el.querySelector('.dbv-sql');
  if (!ta) return;
  s.sql = ta.value;
  s.sqlTouched = true;
  const box = s.el.querySelector('.dbv-result');
  if (box) box.innerHTML = msgHtml('Running...');
  const res = await call('query', { file: s.file, sql: s.sql });
  if (!live(s)) return;
  s.sqlRes = res.success ? res : { error: res.error || 'The query failed' };
  if (s.tab === 'sql') showSqlResult(s);
}

function selectTable(s, name) {
  s.cur = name;
  s.page = 0;
  s.order = '';
  s.dir = 'asc';
  s.q = '';
  s.data = null;
  if (!s.sqlTouched) s.sql = 'SELECT * FROM "' + String(name).replace(/"/g, '""') + '" LIMIT 100;';
  renderList(s);
  renderMain(s);
}

function setTab(s, tab) {
  if (s.tab === tab) return;
  s.tab = tab;
  renderMain(s);
}

function copyCell(s, td) {
  const table = td.closest('table');
  if (!table) return;
  const src = table.getAttribute('data-src');
  const rows = src === 'sql' ? (s.sqlRes && s.sqlRes.rows) : (s.data && s.data.rows);
  if (!rows) return;
  const r = Number(td.getAttribute('data-r'));
  const c = Number(td.getAttribute('data-c'));
  const v = rows[r] ? rows[r][c] : undefined;
  if (v === undefined) return;
  let text = 'NULL';
  if (v !== null) text = typeof v === 'object' ? '<BLOB ' + v.blob + ' bytes>' : String(v);
  navigator.clipboard.writeText(text).then(() => toast(s, 'Copied'), () => toast(s, 'Could not copy'));
}

function onClick(e) {
  const s = st;
  if (!s) return;
  const item = e.target.closest('[data-t]');
  if (item) {
    selectTable(s, item.getAttribute('data-t'));
    return;
  }
  const tab = e.target.closest('[data-tab]');
  if (tab) {
    setTab(s, tab.getAttribute('data-tab'));
    return;
  }
  const th = e.target.closest('th[data-col]');
  if (th && s.tab === 'data') {
    const col = th.getAttribute('data-col');
    if (s.order === col) {
      if (s.dir === 'asc') {
        s.dir = 'desc';
      } else {
        s.order = '';
        s.dir = 'asc';
      }
    } else {
      s.order = col;
      s.dir = 'asc';
    }
    s.page = 0;
    loadRows(s);
    return;
  }
  const act = e.target.closest('[data-act]');
  if (!act) return;
  const name = act.getAttribute('data-act');
  if (name === 'prev' && s.page > 0) {
    s.page--;
    loadRows(s);
  } else if (name === 'next') {
    s.page++;
    loadRows(s);
  } else if (name === 'refresh') {
    s.meta.delete(s.cur);
    refreshAll(s);
  } else if (name === 'run') {
    runSql(s);
  }
}

async function refreshAll(s) {
  const res = await call('open', s.file);
  if (!live(s)) return;
  if (res.success) {
    s.tables = res.tables;
    s.size = res.size;
    renderList(s);
    if (!s.tables.some((t) => t.name === s.cur) && s.tables.length) {
      selectTable(s, s.tables[0].name);
      return;
    }
  }
  renderMain(s);
}

function onInput(e) {
  const s = st;
  if (!s) return;
  const t = e.target;
  if (t.classList.contains('dbv-tfilter')) {
    s.tfilter = t.value;
    renderList(s);
  } else if (t.classList.contains('dbv-q')) {
    s.q = t.value;
    clearTimeout(s.timer);
    s.timer = setTimeout(() => {
      s.page = 0;
      loadRows(s);
    }, 250);
  } else if (t.classList.contains('dbv-sql')) {
    s.sql = t.value;
    s.sqlTouched = true;
  }
}

function onChange(e) {
  const s = st;
  if (!s || !e.target.classList.contains('dbv-limit')) return;
  s.limit = parseInt(e.target.value, 10) || 100;
  s.page = 0;
  loadRows(s);
}

function onKey(e) {
  const s = st;
  if (!s) return;
  if (e.target.classList.contains('dbv-sql') && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    e.stopPropagation();
    runSql(s);
  }
}

function onDbl(e) {
  const s = st;
  if (!s) return;
  const td = e.target.closest('td[data-r]');
  if (td) copyCell(s, td);
}

async function openDb(s) {
  const res = await call('open', s.file);
  if (!live(s)) return;
  const main = s.el.querySelector('.dbv-main');
  if (!res.success) {
    main.innerHTML = msgHtml(res.error || 'Cannot open this database', true);
    s.info('');
    return;
  }
  s.tables = res.tables;
  s.size = res.size;
  const side = s.el.querySelector('.dbv-side');
  side.innerHTML =
    '<div class="dbv-dbname" title="' + attr(s.file) + '">' + esc(s.name) + '</div>' +
    '<div class="dbv-dbmeta">' + fmtSize(res.size) + ' &middot; ' + res.tables.length + ' table' + (res.tables.length === 1 ? '' : 's') + (res.journal ? ' &middot; ' + esc(res.journal) : '') + '</div>' +
    '<input type="text" class="dbv-tfilter" placeholder="Filter tables" spellcheck="false" autocomplete="off">' +
    '<div class="dbv-list"></div>';
  s.info(res.tables.length + ' tables - ' + fmtSize(res.size));
  if (!s.tables.length) {
    renderList(s);
    main.innerHTML = msgHtml('This database has no tables.');
    return;
  }
  selectTable(s, s.tables[0].name);
}

export function destroy() {
  if (st) {
    clearTimeout(st.timer);
    st.dead = true;
  }
  st = null;
}

export function show(root, spec, alive, info) {
  destroy();
  ensureCss();
  const s = {
    file: spec.path,
    name: spec.name,
    alive,
    info: info || (() => {}),
    tables: [],
    cur: '',
    tab: 'data',
    page: 0,
    limit: 100,
    order: '',
    dir: 'asc',
    q: '',
    tfilter: '',
    data: null,
    meta: new Map(),
    sql: '',
    sqlRes: null,
    sqlTouched: false,
    seq: 0,
    timer: 0,
    size: 0,
    dead: false,
    el: null,
  };
  st = s;
  root.innerHTML = '<div class="dbv"><div class="dbv-side"></div><div class="dbv-main">' + msgHtml('Opening database...') + '</div></div>';
  s.el = root.querySelector('.dbv');
  s.el.addEventListener('click', onClick);
  s.el.addEventListener('input', onInput);
  s.el.addEventListener('change', onChange);
  s.el.addEventListener('keydown', onKey);
  s.el.addEventListener('dblclick', onDbl);
  openDb(s);
}