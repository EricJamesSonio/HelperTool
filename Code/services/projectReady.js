'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, exec } = require('child_process');
const stack = require('./security/detect/stackDetector');
const { planLaunch, probe } = require('./security/appLauncher');
const { killTree } = require('./consoleRunner');
const { childEnv } = require('./consoleEnv');

const SKIP = new Set(['node_modules', 'vendor', 'dist', 'build', 'out', 'coverage']);
const LOCKS = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb', 'composer.lock'];
const URL_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d{2,5}/i;
const READY_RE = /ready in|compiled successfully|listening (?:on|at)|successfully started|server (?:is )?running/i;
const ANSI_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const START_TIMEOUT_MS = 90000;
const jobs = new Map();
let storeFile = '';

const has = (dir, name) => fs.existsSync(path.join(dir, name));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return null;
  }
}

function init(app) {
  storeFile = path.join(app.getPath('userData'), 'project-ready.json');
}

function subDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name))
      .map((e) => path.join(dir, e.name));
  } catch (e) {
    return [];
  }
}

function appDirs(repo) {
  const top = subDirs(repo);
  const nested = top.filter((d) => ['apps', 'packages'].includes(path.basename(d))).flatMap(subDirs);
  return [repo, ...top, ...nested].filter((d) => has(d, 'package.json') || has(d, 'composer.json'));
}

function version(cache, tool) {
  if (!cache.has(tool)) {
    cache.set(tool, new Promise((resolve) => {
      exec(tool + ' --version', { timeout: 10000, windowsHide: true, env: childEnv({}) }, (err, out) => {
        resolve(err ? '' : String(out).split('\n')[0].trim());
      });
    }));
  }
  return cache.get(tool);
}

function isWorkspace(repo) {
  const pkg = readJson(path.join(repo, 'package.json'));
  return !!(pkg && pkg.workspaces) || has(repo, 'pnpm-workspace.yaml');
}

function packageManager(repo, dir) {
  const bases = isWorkspace(repo) ? [dir, repo] : [dir];
  for (const base of bases) {
    if (has(base, 'pnpm-lock.yaml')) return 'pnpm';
    if (has(base, 'yarn.lock')) return 'yarn';
    if (has(base, 'bun.lock') || has(base, 'bun.lockb')) return 'bun';
  }
  return 'npm';
}

function needsKey(dir) {
  try {
    return has(dir, 'artisan') && /^APP_KEY=\s*$/m.test(fs.readFileSync(path.join(dir, '.env'), 'utf8'));
  } catch (e) {
    return false;
  }
}

async function inspect(repo, dir, cache) {
  const app = { dir, rel: path.relative(repo, dir).split(path.sep).join('/') || '.', missing: [], blocked: [], steps: [] };
  const info = stack.detect(dir);
  app.framework = info.backend.framework !== 'unknown' ? info.backend.framework : info.frontend.framework;
  const tools = [];
  if (has(dir, '.env.example') && !has(dir, '.env')) {
    app.missing.push('.env');
    app.steps.push({ copyEnv: true });
  }
  if (has(dir, 'composer.json')) {
    tools.push('php', 'composer');
    if (!has(dir, 'vendor/autoload.php')) {
      app.missing.push('vendor');
      app.steps.push({ command: 'composer install --no-interaction' });
    }
    if (needsKey(dir) || (has(dir, 'artisan') && app.missing.includes('.env'))) {
      if (!app.missing.includes('.env')) app.missing.push('APP_KEY');
      app.steps.push({ command: 'php artisan key:generate', onlyIfNoKey: true });
    }
  }
  if (has(dir, 'package.json')) {
    const pkg = readJson(path.join(dir, 'package.json')) || {};
    const pm = packageManager(repo, dir);
    let run = pm;
    tools.push('node');
    if (!(await version(cache, pm))) {
      if ((pm === 'pnpm' || pm === 'yarn') && (await version(cache, 'corepack'))) run = 'corepack ' + pm;
      else app.blocked.push(pm);
    }
    const deps = Object.assign({}, pkg.dependencies, pkg.devDependencies);
    const installed = has(dir, 'node_modules') || (isWorkspace(repo) && has(repo, 'node_modules'));
    if (Object.keys(deps).length && !installed) {
      app.missing.push('node_modules');
      let command = run + ' install --frozen-lockfile';
      if (pm === 'npm') command = has(dir, 'package-lock.json') ? 'npm ci' : 'npm install';
      app.steps.push({ command });
    }
  }
  const versions = [];
  for (const tool of tools) {
    const found = await version(cache, tool);
    if (!found) app.blocked.push(tool);
    versions.push(found);
  }
  const hash = crypto.createHash('sha1').update(versions.join('|') + has(dir, '.env'));
  for (const name of ['package.json', 'composer.json', ...LOCKS]) {
    if (has(dir, name)) hash.update(fs.readFileSync(path.join(dir, name)));
  }
  app.fingerprint = hash.digest('hex');
  return app;
}

async function scan(repo) {
  const cache = new Map();
  const job = jobs.get(repo);
  const apps = [];
  for (const dir of appDirs(repo)) {
    const app = await inspect(repo, dir, cache);
    const error = (job && job.errors[app.rel]) || '';
    apps.push({
      rel: app.rel,
      framework: stack.detect(dir).electron.present ? 'electron' : app.framework,
      missing: app.missing,
      blocked: app.blocked,
      ready: !app.missing.length && !app.blocked.length && !error,
      error,
    });
  }
  return { apps, running: !!(job && job.running), current: job ? job.current : '', log: job ? job.log : [] };
}

function launch(job, command, cwd, onText) {
  const child = spawn(command, {
    cwd,
    shell: true,
    windowsHide: true,
    detached: process.platform !== 'win32',
    env: Object.assign({}, childEnv({}), { BROWSER: 'none', NO_COLOR: '1' }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  job.child = child;
  const onData = (chunk) => onText(String(chunk).replace(ANSI_RE, ''));
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('error', (e) => onText(e.message));
  return child;
}

function install(job, command, cwd, onText) {
  return new Promise((resolve) => {
    launch(job, command, cwd, onText).on('close', (code) => resolve(code === 0));
  });
}

async function startTest(job, command, cwd, onText) {
  let url = '';
  let ready = false;
  let exited = false;
  const child = launch(job, command, cwd, (text) => {
    const match = URL_RE.exec(text);
    if (match) url = match[0].replace('0.0.0.0', 'localhost');
    if (READY_RE.test(text)) ready = true;
    onText(text);
  });
  child.on('exit', () => {
    exited = true;
  });
  const deadline = Date.now() + START_TIMEOUT_MS;
  let passed = false;
  while (!passed && !exited && !job.cancelled && Date.now() < deadline) {
    await sleep(1000);
    passed = url ? await probe(url) : ready;
  }
  const ok = passed && !exited;
  killTree(child);
  return ok;
}

async function prepare(repo, rel, job, onText) {
  const dir = path.resolve(repo, rel);
  const app = await inspect(repo, dir, new Map());
  if (app.blocked.length) throw new Error('Install these first: ' + app.blocked.join(', '));
  for (const step of app.steps) {
    if (job.cancelled) return;
    if (step.copyEnv) {
      fs.copyFileSync(path.join(dir, '.env.example'), path.join(dir, '.env'), fs.constants.COPYFILE_EXCL);
    } else if (!step.onlyIfNoKey || needsKey(dir)) {
      onText('$ ' + step.command);
      if (!(await install(job, step.command, dir, onText))) throw new Error('"' + step.command + '" failed');
    }
  }
  const planned = has(dir, 'artisan') ? { command: 'php artisan serve' } : planLaunch(repo, [dir]).items[0];
  if (planned && !job.cancelled) {
    onText('$ ' + planned.command + '   (start test)');
    if (!(await startTest(job, planned.command, dir, onText)) && !job.cancelled) {
      throw new Error('Start test failed: ' + planned.command);
    }
  }
  if (job.cancelled) return;
  const after = await inspect(repo, dir, new Map());
  const store = readJson(storeFile) || {};
  store[repo] = Object.assign({}, store[repo], { [rel]: after.fingerprint });
  fs.writeFileSync(storeFile, JSON.stringify(store, null, 2));
}

async function run(repo, rels, emit) {
  const existing = jobs.get(repo);
  if (existing && existing.running) return;
  const job = { running: true, cancelled: false, child: null, current: '', log: [], errors: {} };
  jobs.set(repo, job);
  const known = new Set(appDirs(repo).map((d) => path.relative(repo, d).split(path.sep).join('/') || '.'));
  const onText = (text) => {
    const line = text.trimEnd();
    if (!line) return;
    job.log.push(line);
    if (job.log.length > 200) job.log.shift();
    emit({ repo, line });
  };
  for (const rel of rels.filter((r) => known.has(r))) {
    if (job.cancelled) break;
    job.current = rel;
    emit({ repo, refresh: true });
    try {
      await prepare(repo, rel, job, onText);
    } catch (e) {
      job.errors[rel] = e.message;
      onText(e.message);
      break;
    }
  }
  job.running = false;
  job.current = '';
  emit({ repo, refresh: true });
}

function cancel(repo) {
  const job = jobs.get(repo);
  if (!job || !job.running) return;
  job.cancelled = true;
  killTree(job.child);
}

function cancelAll() {
  for (const repo of jobs.keys()) cancel(repo);
}

module.exports = { init, scan, run, cancel, cancelAll };