'use strict';

const fs = require('fs');
const path = require('path');
const { spawn, exec } = require('child_process');
const stack = require('./security/detect/stackDetector');
const { planLaunch, probe } = require('./security/appLauncher');
const { killTree } = require('./consoleRunner');
const { childEnv } = require('./consoleEnv');

const SKIP = new Set(['node_modules', 'vendor', 'dist', 'build', 'out', 'coverage']);
const URL_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d{2,5}/i;
const READY_RE = /ready in|compiled successfully|listening (?:on|at)|successfully started|server (?:is )?running/i;
const ELECTRON_FAIL_RE = /Cannot find module|Uncaught Exception|A JavaScript error occurred|Electron failed to install/i;
const ANSI_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const START_TIMEOUT_MS = 90000;
const ELECTRON_ALIVE_MS = 12000;
const MAX_LOG = 500;
const jobs = new Map();

const has = (dir, name) => fs.existsSync(path.join(dir, name));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const relOf = (repo, dir) => path.relative(repo, dir).split(path.sep).join('/') || '.';

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return null;
  }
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
  const info = stack.detect(dir);
  const app = { dir, rel: relOf(repo, dir), run: 'npm', missing: [], blocked: [], steps: [], checks: [] };
  app.electron = info.electron.present;
  app.framework = info.backend.framework !== 'unknown' ? info.backend.framework : info.frontend.framework;
  if (app.electron) app.framework = 'electron';
  const note = (text) => app.checks.push('[' + app.rel + '] ' + text);
  const tools = [];
  note('detected: ' + app.framework);
  if (has(dir, '.env')) note('.env: found');
  else if (has(dir, '.env.example')) {
    note('.env: missing, will be copied from .env.example');
    app.missing.push('.env');
    app.steps.push({ copyEnv: true });
  } else note('.env: not required (no .env.example)');
  if (has(dir, 'composer.json')) {
    tools.push('php', 'composer');
    const vendor = has(dir, 'vendor/autoload.php');
    note('composer.json: found, vendor: ' + (vendor ? 'found' : 'missing'));
    if (!vendor) {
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
    app.run = pm;
    tools.push('node');
    if (!(await version(cache, pm))) {
      if ((pm === 'pnpm' || pm === 'yarn') && (await version(cache, 'corepack'))) app.run = 'corepack ' + pm;
      else app.blocked.push(pm);
    }
    note('package manager: ' + app.run);
    const deps = Object.assign({}, pkg.dependencies, pkg.devDependencies);
    const installed = has(dir, 'node_modules') || (isWorkspace(repo) && has(repo, 'node_modules'));
    const needed = Object.keys(deps).length > 0;
    note('node_modules: ' + (installed ? 'found' : needed ? 'missing' : 'not required'));
    if (needed && !installed) {
      app.missing.push('node_modules');
      let command = app.run + ' install --frozen-lockfile';
      if (pm === 'npm') command = has(dir, 'package-lock.json') ? 'npm ci' : 'npm install';
      app.steps.push({ command });
    }
  }
  for (const tool of tools) {
    const found = await version(cache, tool);
    note(tool + ': ' + (found || 'not found'));
    if (!found) app.blocked.push(tool);
  }
  return app;
}

async function scan(repo) {
  const cache = new Map();
  const job = jobs.get(repo);
  const apps = [];
  const checks = ['Checked at ' + new Date().toLocaleTimeString()];
  for (const dir of appDirs(repo)) {
    const app = await inspect(repo, dir, cache);
    const result = (job && job.results[app.rel]) || null;
    checks.push(...app.checks);
    apps.push({
      rel: app.rel,
      framework: app.framework,
      missing: app.missing,
      blocked: app.blocked,
      ready: !app.missing.length && !app.blocked.length && !(result && result.ok === false),
      result,
    });
  }
  return {
    apps,
    checks,
    running: !!(job && job.running),
    current: job ? job.current : '',
    log: job ? job.log : [],
    jobs: Array.from(jobs, ([jobRepo, j]) => ({ repo: jobRepo, running: j.running })),
  };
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

async function startTest(job, command, cwd, electron, onText) {
  let url = '';
  let ready = false;
  let broken = false;
  let exitCode;
  const child = launch(job, command, cwd, (text) => {
    const match = URL_RE.exec(text);
    if (match) url = match[0].replace('0.0.0.0', 'localhost');
    if (READY_RE.test(text)) ready = true;
    if (electron && ELECTRON_FAIL_RE.test(text)) broken = true;
    onText(text);
  });
  child.on('exit', (code) => {
    exitCode = code;
  });
  const started = Date.now();
  let passed = false;
  while (!passed && !broken && exitCode === undefined && !job.cancelled && Date.now() - started < START_TIMEOUT_MS) {
    await sleep(1000);
    if (electron) passed = Date.now() - started >= ELECTRON_ALIVE_MS;
    else passed = url ? await probe(url) : ready;
  }
  const ok = passed && !broken && exitCode === undefined;
  if (exitCode === undefined) killTree(child);
  if (ok) return { ok, text: electron ? 'test passed: stayed running' : 'test passed' };
  if (broken) return { ok, text: 'test failed: startup error, see the log' };
  if (exitCode === 0 && electron) return { ok, text: 'test failed: closed early, another copy may be running' };
  if (exitCode !== undefined) return { ok, text: 'test failed: exited with code ' + exitCode };
  return { ok, text: 'test failed: no ready signal' };
}

function startCommand(repo, app) {
  if (has(app.dir, 'artisan')) return 'php artisan serve';
  if (!app.electron) {
    const planned = planLaunch(repo, [app.dir]).items[0];
    return planned ? planned.command : '';
  }
  const pkg = readJson(path.join(app.dir, 'package.json')) || {};
  const name = ['start', 'dev'].find((n) => pkg.scripts && pkg.scripts[n]);
  return name ? app.run + ' run ' + name : '';
}

async function prepare(repo, rel, job, onText) {
  const dir = path.resolve(repo, rel);
  const app = await inspect(repo, dir, new Map());
  app.checks.forEach(onText);
  if (app.blocked.length) throw new Error('Install these first: ' + app.blocked.join(', '));
  for (const step of app.steps) {
    if (job.cancelled) return;
    if (step.copyEnv) {
      onText('copying .env.example to .env');
      fs.copyFileSync(path.join(dir, '.env.example'), path.join(dir, '.env'), fs.constants.COPYFILE_EXCL);
    } else if (!step.onlyIfNoKey || needsKey(dir)) {
      onText('$ ' + step.command);
      if (!(await install(job, step.command, dir, onText))) throw new Error('"' + step.command + '" failed');
    }
  }
  if (job.cancelled) return;
  const command = startCommand(repo, app);
  if (!command) {
    job.results[rel] = { ok: null, text: 'no start script to test' };
    onText('[' + rel + '] no start script to test');
    return;
  }
  onText('$ ' + command + '   (start test)');
  const result = await startTest(job, command, dir, app.electron, onText);
  if (job.cancelled) return;
  job.results[rel] = result;
  onText('[' + rel + '] ' + result.text);
}

async function run(repo, rels, emit) {
  const existing = jobs.get(repo);
  if (existing && existing.running) return;
  const job = { running: true, cancelled: false, child: null, current: '', log: [], results: {} };
  jobs.set(repo, job);
  const known = new Set(appDirs(repo).map((d) => relOf(repo, d)));
  const onText = (text) => {
    const line = text.trimEnd();
    if (!line) return;
    job.log.push(line);
    if (job.log.length > MAX_LOG) job.log.shift();
    emit({ repo, line });
  };
  for (const rel of rels.filter((r) => known.has(r))) {
    if (job.cancelled) break;
    job.current = rel;
    emit({ repo, refresh: true });
    try {
      await prepare(repo, rel, job, onText);
    } catch (e) {
      job.results[rel] = { ok: false, text: e.message };
      onText(e.message);
      break;
    }
  }
  onText(job.cancelled ? 'Cancelled.' : 'Finished.');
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

module.exports = { scan, run, cancel, cancelAll };