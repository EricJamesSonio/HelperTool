'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { RESULT_FILE, resolveTarget } = require('./consoleEnv');

const MANIFEST_REL = path.join('.helper', 'console.json');
const WIPE_PHRASE = 'WIPE EVERYTHING';
const DETECT_DIRS = ['.', 'backend', 'frontend', 'server', 'client', 'api', 'web', 'app'];
const TEST_FILE_RE = /\.(test|spec|e2e-spec|e2e-test)\.[cm]?[jt]sx?$/;
const SCRIPT_NAME_RE = /^[A-Za-z0-9:_.-]+$/;
const NODE_FILE_RE = /^[\w./\\-]+$/;
const RISKS = ['readonly', 'adds', 'changes', 'destructive'];
const SKIP_SCRIPTS = new Set(['install', 'preinstall', 'postinstall', 'prepare', 'prepublish', 'prepublishOnly', 'postpublish', 'prepack', 'postpack']);
const IGNORE_DIRS = new Set(['node_modules', 'vendor', 'bin', 'obj', 'target', 'venv', 'env', '__pycache__', 'dist', 'build', 'storage']);
const GROUP_DIRS = ['apps', 'packages', 'services', 'libs', 'modules', 'projects'];

let _trustFile = null;

function init(app) {
  _trustFile = path.join(app.getPath('userData'), 'repo-console', 'trust.json');
}

function getRepoConsoleDir() {
  if (!_trustFile) throw new Error('Repo Console storage has not been initialized.');
  return path.dirname(_trustFile);
}

function readTrust() {
  try {
    return JSON.parse(fs.readFileSync(_trustFile, 'utf8')) || {};
  } catch (e) {
    return {};
  }
}

function writeTrust(map) {
  fs.mkdirSync(path.dirname(_trustFile), { recursive: true });
  fs.writeFileSync(_trustFile, JSON.stringify(map, null, 2));
}

function readPackage(dir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const deps = Object.assign({}, pkg.dependencies || {}, pkg.devDependencies || {});
    return { scripts: pkg.scripts || {}, deps };
  } catch (e) {
    return { scripts: {}, deps: {} };
  }
}

function isInside(root, target) {
  const rel = path.relative(root, target);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function countFiles(dir, re) {
  let n = 0;
  let seen = 0;
  const skip = new Set(['node_modules', 'vendor', 'dist', 'build', 'coverage', 'out', 'target']);
  const stack = [dir];
  while (stack.length && seen < 20000) {
    const d = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch (e) {
      continue;
    }
    for (const e of entries) {
      seen += 1;
      if (e.name.startsWith('.') || skip.has(e.name)) continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (re.test(e.name)) n += 1;
    }
  }
  return n;
}

function suiteCommand(runner) {
  if (runner === 'vitest') {
    return 'npm test -- --reporter=default --reporter=json --outputFile.json=' + RESULT_FILE;
  }
  return 'npm test -- --json --outputFile=' + RESULT_FILE;
}

function classify(name) {
  const n = name.toLowerCase();
  let page = 'scripts';
  if (n.includes('seed')) page = 'seeds';
  else if (/migrat|prisma|db:|reset|schema/.test(n)) page = 'database';
  let risk = 'changes';
  if (/reset|wipe|drop|clean|purge|delete/.test(n)) risk = 'destructive';
  else if (/status|audit|inspect|check|lint|generate|typecheck|build/.test(n)) risk = 'readonly';
  const needsDb = (page === 'seeds' || page === 'database') && !/generate/.test(n);
  return { page, risk, needsDb };
}

function bodyAppEnv(body) {
  const m = body ? /APP_ENV=([A-Za-z0-9_-]+)/.exec(body) : null;
  return m ? m[1] : null;
}

function listDir(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return [];
  }
}

function where(rel) {
  return rel === '.' ? 'the repo root' : rel;
}

function classifyTool(name) {
  const info = classify(name);
  const readonlyRe = /(^|[:_.-])(test|tests|analy[sz]e|stan|vet)($|[:_.-])/i;
  if (info.risk !== 'destructive' && readonlyRe.test(name)) info.risk = 'readonly';
  return info;
}

function detectNode(dir, rel, actions, suites) {
  const { scripts, deps } = readPackage(dir);
  const runner = deps.vitest ? 'vitest' : deps.jest ? 'jest' : null;
  const hasSuite = !!(runner && scripts.test);
  const longRunRe = /(^|:)(start|dev|serve|watch|debug)(:|$)/;
  const groups = new Map();
  for (const name of Object.keys(scripts)) {
    if (SKIP_SCRIPTS.has(name) || !SCRIPT_NAME_RE.test(name)) continue;
    if (name === 'test' && hasSuite) continue;
    const hook = /^(pre|post)(.+)$/.exec(name);
    if (hook && scripts[hook[2]]) continue;
    const isProd = /:prod(uction)?$/.test(name);
    const base = name.replace(/:(prod(uction)?|local)$/, '');
    const info = classifyTool(base);
    let key = info.needsDb ? base : name;
    let slot = info.needsDb && isProd ? 'production' : 'local';
    const taken = groups.get(key);
    if (taken && taken.names[slot]) {
      key = name;
      slot = 'local';
    }
    if (!groups.has(key)) groups.set(key, { info, names: {} });
    groups.get(key).names[slot] = name;
  }
  for (const [key, group] of groups) {
    const info = group.info;
    const names = group.names;
    const targets = {};
    if (names.local) targets.local = { script: names.local, appEnv: bodyAppEnv(scripts[names.local]) || 'development' };
    if (names.production) targets.production = { script: names.production, appEnv: bodyAppEnv(scripts[names.production]) || 'production' };
    const longRunning = longRunRe.test(key);
    let section = rel === '.' ? 'Scripts' : rel.charAt(0).toUpperCase() + rel.slice(1);
    if (info.page === 'seeds') section = 'Seeds';
    else if (info.page === 'database') section = 'Database';
    else if (longRunning) section = 'Dev servers' + (rel === '.' ? '' : ' / ' + rel);
    actions.push({
      id: 'pkg:' + rel + ':' + key,
      page: info.page,
      section,
      title: key,
      summary: 'Runs "npm run ' + (names.local || names.production) + '" in ' + where(rel) + '. Read the script in package.json to see exactly what it does.',
      risk: info.risk,
      warn: longRunning ? 'This keeps running until you press Stop. Other console jobs for this repository wait until it ends.' : null,
      warnProd: info.needsDb ? 'This targets the PRODUCTION database. Take a backup first.' : null,
      does: ['Runs the npm script "' + key + '" from ' + (rel === '.' ? 'the repo root' : rel + '/package.json') + '.'],
      changes: info.risk === 'readonly' ? ['Nothing the console knows about.'] : ['Whatever the script does. Review it before running.'],
      keeps: null,
      twice: null,
      order: null,
      needsDb: info.needsDb,
      cwd: rel,
      targets,
      autoAnswer: null,
    });
  }
  if (hasSuite) {
    const label = rel === '.' ? 'root' : rel;
    suites.push({
      id: label,
      title: label + ' tests',
      runner,
      command: suiteCommand(runner),
      cwd: rel,
      dir: '.',
    });
  }
}

function projectDirs(repoPath) {
  const out = [];
  const add = (rel) => {
    if (!out.includes(rel)) out.push(rel);
  };
  const hasPackage = (dir) => fs.existsSync(path.join(dir, 'package.json'));
  for (const rel of DETECT_DIRS) {
    if (fs.existsSync(path.resolve(repoPath, rel))) add(rel);
  }
  for (const e of listDir(repoPath)) {
    if (!e.isDirectory() || e.name.startsWith('.') || IGNORE_DIRS.has(e.name)) continue;
    const full = path.join(repoPath, e.name);
    if (GROUP_DIRS.includes(e.name)) {
      for (const c of listDir(full)) {
        if (!c.isDirectory() || c.name.startsWith('.') || IGNORE_DIRS.has(c.name)) continue;
        if (hasPackage(path.join(full, c.name))) add(e.name + '/' + c.name);
      }
    } else if (hasPackage(full)) {
      add(e.name);
    }
  }
  return out.slice(0, 30);
}

function detect(repoPath) {
  const actions = [];
  const suites = [];
  for (const rel of projectDirs(repoPath)) {
    const dir = path.resolve(repoPath, rel);
    if (!fs.existsSync(dir) || !fs.existsSync(path.join(dir, 'package.json'))) continue;
    try {
      detectNode(dir, rel, actions, suites);
    } catch (e) {
      /* an unreadable package.json must not hide the other projects */
    }
  }
  return { actions, suites };
}

function normalizeManifest(parsed) {
  const actions = [];
  for (const a of Array.isArray(parsed.actions) ? parsed.actions : []) {
    if (!a || typeof a.id !== 'string' || typeof a.title !== 'string') continue;
    const targets = a.targets && typeof a.targets === 'object' ? a.targets : { local: { script: a.script, node: a.node, command: a.command, appEnv: a.appEnv } };
    actions.push({
      id: a.id,
      page: ['seeds', 'database'].includes(a.page) ? a.page : 'scripts',
      section: a.section || 'Scripts',
      title: a.title,
      summary: a.summary || '',
      risk: RISKS.includes(a.risk) ? a.risk : 'changes',
      warn: a.warn || null,
      warnProd: a.warnProd || null,
      does: Array.isArray(a.does) ? a.does : [],
      changes: Array.isArray(a.changes) ? a.changes : [],
      keeps: a.keeps || null,
      twice: a.twice || null,
      order: a.order || null,
      needsDb: a.needsDb !== false && ['seeds', 'database'].includes(a.page),
      cwd: a.cwd || '.',
      targets,
      autoAnswer: a.autoAnswer && typeof a.autoAnswer.when === 'string' ? { when: a.autoAnswer.when } : null,
    });
  }
  const suites = [];
  for (const s of Array.isArray(parsed.suites) ? parsed.suites : []) {
    if (!s || typeof s.id !== 'string' || !['jest', 'vitest'].includes(s.runner)) continue;
    suites.push({
      id: s.id,
      title: s.title || s.id + ' tests',
      runner: s.runner,
      command: suiteCommand(s.runner),
      cwd: s.cwd || '.',
      dir: s.dir || 'src',
    });
  }
  return { actions, suites };
}

function scriptKey(repoPath, cwd, script) {
  return path.resolve(repoPath, cwd || '.') + '|' + script;
}

function mergeDetected(repoPath, normalized) {
  const ids = new Set(normalized.actions.map((a) => a.id));
  const used = new Set();
  for (const a of normalized.actions) {
    for (const t of Object.values(a.targets || {})) {
      if (t && t.script) used.add(scriptKey(repoPath, a.cwd, t.script));
    }
  }
  const found = detect(repoPath);
  const extra = found.actions.filter((a) => {
    if (ids.has(a.id)) return false;
    return !Object.values(a.targets).some((t) => t && t.script && used.has(scriptKey(repoPath, a.cwd, t.script)));
  });
  const suiteIds = new Set(normalized.suites.map((s) => s.id));
  const extraSuites = found.suites.filter((s) => !suiteIds.has(s.id));
  return {
    actions: normalized.actions.concat(extra),
    suites: normalized.suites.concat(extraSuites),
  };
}

function load(repoPath) {
  const file = path.join(repoPath, MANIFEST_REL);
  let raw = null;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    raw = null;
  }
  if (raw === null) {
    return Object.assign({ repoPath, source: 'detected', trusted: true, hash: null, wipePhrase: WIPE_PHRASE, notice: '' }, detect(repoPath));
  }
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return Object.assign(
      { repoPath, source: 'detected', trusted: true, hash: null, wipePhrase: WIPE_PHRASE, notice: '.helper/console.json is not valid JSON, so detected scripts are shown instead.' },
      detect(repoPath)
    );
  }
  const trusted = readTrust()[repoPath] === hash;
  const merged = mergeDetected(repoPath, normalizeManifest(parsed));
  return Object.assign(
    { repoPath, source: 'manifest', trusted, hash, wipePhrase: typeof parsed.wipePhrase === 'string' ? parsed.wipePhrase : WIPE_PHRASE, notice: '' },
    merged
  );
}

function planTarget(ctx, item, t) {
  const root = ctx.repoPath;
  const cwd = path.resolve(root, item.cwd || '.');
  const blocked = ctx.source === 'manifest' && !ctx.trusted;
  const plan = {
    display: '',
    command: '',
    cwd,
    missing: false,
    blocked,
    appEnv: 'development',
    scriptBody: null,
    target: null,
    remote: false,
    strong: false,
  };
  if (!t || !isInside(root, cwd) || !fs.existsSync(cwd)) {
    plan.missing = true;
    plan.target = resolveTarget(root, plan.appEnv);
    return plan;
  }
  if (t.script) {
    plan.display = 'npm run ' + t.script;
    plan.command = plan.display;
    if (!SCRIPT_NAME_RE.test(String(t.script))) plan.missing = true;
    else {
      plan.scriptBody = readPackage(cwd).scripts[t.script] || null;
      if (!plan.scriptBody) plan.missing = true;
    }
  } else if (t.node) {
    const rel = String(t.node);
    plan.display = 'node ' + rel;
    plan.command = 'node "' + rel + '"';
    const full = path.resolve(cwd, rel);
    if (!NODE_FILE_RE.test(rel) || !isInside(root, full) || !fs.existsSync(full)) plan.missing = true;
  } else if (typeof t.command === 'string' && t.command.trim()) {
    plan.display = t.command.trim();
    plan.command = plan.display;
  } else {
    plan.missing = true;
  }
  plan.appEnv = bodyAppEnv(plan.scriptBody) || (typeof t.appEnv === 'string' && /^[A-Za-z0-9_-]+$/.test(t.appEnv) ? t.appEnv : 'development');
  plan.target = resolveTarget(cwd, plan.appEnv);
  plan.remote = !!plan.target.remote;
  plan.strong = plan.appEnv === 'production' || plan.remote;
  return plan;
}

function publicPlan(plan) {
  return {
    display: plan.display,
    missing: plan.missing,
    blocked: plan.blocked,
    appEnv: plan.appEnv,
    target: plan.target,
    remote: plan.remote,
    strong: plan.strong,
  };
}

function describe(repoPath) {
  const ctx = load(repoPath);
  const items = ctx.actions.map((item) => {
    const targets = {};
    for (const envKey of ['local', 'production']) {
      if (item.targets && item.targets[envKey]) targets[envKey] = publicPlan(planTarget(ctx, item, item.targets[envKey]));
    }
    const view = Object.assign({}, item, { targets });
    delete view.autoAnswer;
    delete view.cwd;
    return view;
  });
  const suites = ctx.suites.map((s) => ({
    id: s.id,
    title: s.title,
    runner: s.runner,
    files: countFiles(path.join(path.resolve(repoPath, s.cwd), s.dir), TEST_FILE_RE),
  }));
  return {
    source: ctx.source,
    trusted: ctx.trusted,
    hash: ctx.hash,
    wipePhrase: ctx.wipePhrase,
    notice: ctx.notice,
    items,
    suites,
  };
}

function resolveAction(repoPath, id, envKey) {
  const ctx = load(repoPath);
  const key = envKey === 'production' ? 'production' : 'local';
  const item = ctx.actions.find((a) => a.id === id) || null;
  if (!item) return { ctx, item: null, plan: null, envKey: key };
  const t = item.targets ? item.targets[key] : null;
  if (!t) return { ctx, item, plan: null, envKey: key };
  return { ctx, item, plan: planTarget(ctx, item, t), envKey: key };
}

function resolveSuites(repoPath, which) {
  const ctx = load(repoPath);
  const chosen = !which || which === 'all' ? ctx.suites : ctx.suites.filter((s) => s.id === which);
  return chosen
    .map((s) => {
      const cwd = path.resolve(repoPath, s.cwd);
      return {
        id: s.id,
        title: s.title,
        runner: s.runner,
        command: s.command,
        cwd,
        files: countFiles(path.join(cwd, s.dir), TEST_FILE_RE),
        valid: isInside(repoPath, cwd) && fs.existsSync(cwd),
      };
    })
    .filter((s) => s.valid);
}

function getContext(repoPath) {
  const ctx = load(repoPath);
  return { source: ctx.source, trusted: ctx.trusted, hash: ctx.hash };
}

function trust(repoPath, hash) {
  const ctx = load(repoPath);
  if (ctx.source !== 'manifest') throw new Error('This repository has no console manifest to trust.');
  if (!hash || hash !== ctx.hash) throw new Error('The manifest changed since you reviewed it. Reload and review it again.');
  const map = readTrust();
  map[repoPath] = hash;
  writeTrust(map);
  return true;
}

function isTrusted(key, hash) {
  return typeof key === 'string' && !!hash && readTrust()[key] === hash;
}

function setTrusted(key, hash) {
  if (typeof key !== 'string' || !key || typeof hash !== 'string' || !hash) {
    throw new Error('A trust key and content hash are required.');
  }

  const map = readTrust();
  map[key] = hash;
  writeTrust(map);
  return true;
}

module.exports = {
  init,
  getRepoConsoleDir,
  describe,
  resolveAction,
  resolveSuites,
  getContext,
  trust,
  isInside,
  isTrusted,
  setTrusted,
  RESULT_FILE,
  WIPE_PHRASE,
};