'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
const { spawn, exec } = require('child_process');
const { planLaunch } = require('./security/appLauncher');
const { killTree } = require('./consoleRunner');
const { childEnv } = require('./consoleEnv');

let rawFs = fs;
try {
  rawFs = require('original-fs');
} catch (e) {
  rawFs = fs;
}

const SELF_MODULES = path.resolve(__dirname, '..', 'node_modules');
const SKIP = new Set(['node_modules', 'vendor', 'dist', 'build', 'out', 'coverage']);
const URL_RE = /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):\d{2,5}/i;
const READY_RE = /ready in|compiled successfully|listening (?:on|at)|successfully started|server (?:is )?running/i;
const ELECTRON_FAIL_RE = /Cannot find module|Uncaught Exception|A JavaScript error occurred|Electron failed to install/i;
const ANSI_RE = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;
const START_TIMEOUT_MS = 90000;
const HTTP_TIMEOUT_MS = 60000;
const ELECTRON_ALIVE_MS = 12000;
const VERSION_TTL_MS = 600000;
const MAX_LOG = 500;
const FRAMEWORKS = [
  ['electron', 'electron'],
  ['next', 'nextjs'],
  ['nuxt', 'nuxt'],
  ['@nestjs/core', 'nestjs'],
  ['@angular/core', 'angular'],
  ['@sveltejs/kit', 'sveltekit'],
  ['vue', 'vue'],
  ['react', 'react'],
  ['express', 'express'],
  ['fastify', 'fastify'],
  ['vite', 'vite'],
];
const jobs = new Map();
const versions = new Map();

const has = (dir, name) => fs.existsSync(path.join(dir, name));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const relOf = (repo, dir) => path.relative(repo, dir).split(path.sep).join('/') || '.';
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

async function readJson(file) {
  try {
    return JSON.parse(await fs.promises.readFile(file, 'utf8'));
  } catch (e) {
    return null;
  }
}

async function subDirs(dir) {
  try {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIP.has(e.name))
      .map((e) => path.join(dir, e.name));
  } catch (e) {
    return [];
  }
}

async function appDirs(repo) {
  const top = await subDirs(repo);
  const groups = top.filter((d) => ['apps', 'packages'].includes(path.basename(d)));
  const nested = (await Promise.all(groups.map(subDirs))).flat();
  return [repo, ...top, ...nested].filter((d) => has(d, 'package.json') || has(d, 'composer.json'));
}

function version(tool) {
  const hit = versions.get(tool);
  if (hit && Date.now() - hit.at < VERSION_TTL_MS) return hit.value;
  const value = new Promise((resolve) => {
    exec(tool + ' --version', { timeout: 10000, windowsHide: true, env: childEnv({}) }, (err, out) => {
      if (err) versions.delete(tool);
      resolve(err ? '' : String(out).split('\n')[0].trim());
    });
  });
  versions.set(tool, { at: Date.now(), value });
  return value;
}

async function isWorkspace(repo) {
  if (has(repo, 'pnpm-workspace.yaml')) return true;
  const pkg = await readJson(path.join(repo, 'package.json'));
  return !!(pkg && pkg.workspaces);
}

function packageManager(bases) {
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

function sqliteFile(dir) {
  let env = '';
  try {
    env = fs.readFileSync(path.join(dir, has(dir, '.env') ? '.env' : '.env.example'), 'utf8');
  } catch (e) {
    return '';
  }
  if (!/^DB_CONNECTION=["']?sqlite["']?\s*$/m.test(env)) return '';
  if (/^DB_DATABASE=[ \t]*\S/m.test(env)) return '';
  return path.join(dir, 'database', 'database.sqlite');
}

function hasContent(file) {
  try {
    return fs.statSync(file).size > 0;
  } catch (e) {
    return false;
  }
}

function frameworkOf(deps, composer) {
  const req = (composer && composer.require) || {};
  if (req['laravel/framework']) return 'laravel';
  if (req['symfony/framework-bundle']) return 'symfony';
  const found = FRAMEWORKS.find(([name]) => deps[name]);
  if (found) return found[1];
  return composer ? 'php' : 'node';
}

async function brokenPackage(name, bases) {
  const base = bases.find((b) => has(b, name));
  if (!base) return true;
  const root = path.join(base, name);
  const meta = await readJson(path.join(root, 'package.json'));
  if (!meta) return true;
  const bins = typeof meta.bin === 'string' ? [meta.bin] : Object.values(meta.bin || {});
  if (bins.some((file) => !has(root, file))) return true;
  if (name === 'electron' && meta.scripts && meta.scripts.postinstall) {
    try {
      const binary = (await fs.promises.readFile(path.join(root, 'path.txt'), 'utf8')).trim();
      return !has(path.join(root, 'dist'), binary);
    } catch (e) {
      return true;
    }
  }
  return false;
}

async function damagedNode(dir, bases, pm, pkg, checkMarker) {
  const found = [];
  const own = path.join(dir, 'node_modules');
  const marker = { npm: '.package-lock.json', pnpm: '.modules.yaml' }[pm];
  if (checkMarker && marker && fs.existsSync(own) && !has(own, marker)) found.push('interrupted install');
  const optional = pkg.optionalDependencies || {};
  const names = Object.keys(Object.assign({}, pkg.dependencies, pkg.devDependencies)).filter((n) => !optional[n]);
  const broken = await Promise.all(names.map((name) => brokenPackage(name, bases)));
  return found.concat(names.filter((_, i) => broken[i]));
}

async function damagedVendor(dir) {
  if (!has(dir, 'vendor/autoload.php')) return ['autoload.php'];
  const root = path.join(dir, 'vendor', 'composer');
  const installed = await readJson(path.join(root, 'installed.json'));
  if (!installed) return ['installed.json'];
  const list = Array.isArray(installed) ? installed : installed.packages || [];
  return list
    .filter((p) => p['install-path'] && !fs.existsSync(path.resolve(root, p['install-path'])))
    .map((p) => p.name);
}

const summary = (label, list) => label + ': ' + list.length + ' broken (' + list.slice(0, 3).join(', ') + (list.length > 3 ? ', ...' : '') + ')';

async function inspect(repo, dir) {
  const pkg = has(dir, 'package.json') ? (await readJson(path.join(dir, 'package.json'))) || {} : null;
  const composer = has(dir, 'composer.json') ? (await readJson(path.join(dir, 'composer.json'))) || {} : null;
  const deps = Object.assign({}, pkg && pkg.dependencies, pkg && pkg.devDependencies);
  const app = { dir, rel: relOf(repo, dir), run: 'npm', missing: [], damaged: [], broken: [], blocked: [], steps: [], checks: [] };
  app.electron = !!deps.electron;
  app.framework = frameworkOf(deps, composer);
  const note = (text) => app.checks.push('[' + app.rel + '] ' + text);
  const tools = [];
  note('detected: ' + app.framework);
  if (has(dir, '.env')) note('.env: found');
  else if (has(dir, '.env.example')) {
    note('.env: missing, will be copied from .env.example');
    app.missing.push('.env');
    app.steps.push({ copyEnv: true });
  } else note('.env: not required (no .env.example)');
  if (composer) {
    tools.push('php', 'composer');
    const vendor = path.join(dir, 'vendor');
    let install = false;
    if (!fs.existsSync(vendor)) {
      note('vendor: missing');
      app.missing.push('vendor');
      install = true;
    } else {
      const bad = await damagedVendor(dir);
      note(bad.length ? summary('vendor', bad) : 'vendor: ok');
      if (bad.length) {
        app.damaged.push(summary('vendor', bad));
        app.broken.push(vendor);
        install = true;
      }
    }
    if (install) app.steps.push({ command: 'composer install --no-interaction' });
    if (needsKey(dir) || (has(dir, 'artisan') && app.missing.includes('.env'))) {
      if (!app.missing.includes('.env')) app.missing.push('APP_KEY');
      app.steps.push({ command: 'php artisan key:generate', onlyIfNoKey: true });
    }
    const database = has(dir, 'artisan') ? sqliteFile(dir) : '';
    if (database) {
      const filled = hasContent(database);
      note('sqlite database: ' + (filled ? 'found' : 'missing or empty'));
      if (!filled) {
        app.missing.push('database.sqlite');
        app.steps.push({ database });
        app.steps.push({ command: 'php artisan migrate --force --no-interaction' });
      }
    }
  }
  if (pkg) {
    const workspace = await isWorkspace(repo);
    const roots = workspace && !samePath(repo, dir) ? [dir, repo] : [dir];
    const pm = packageManager(roots);
    app.run = pm;
    tools.push('node');
    if (!(await version(pm))) {
      if ((pm === 'pnpm' || pm === 'yarn') && (await version('corepack'))) app.run = 'corepack ' + pm;
      else app.blocked.push(pm);
    }
    note('package manager: ' + app.run);
    const bases = roots.map((r) => path.join(r, 'node_modules'));
    let install = false;
    if (!Object.keys(deps).length) note('node_modules: not required');
    else if (!bases.some((b) => fs.existsSync(b))) {
      note('node_modules: missing');
      app.missing.push('node_modules');
      install = true;
    } else {
      const bad = await damagedNode(dir, bases, pm, pkg, !workspace || samePath(repo, dir));
      note(bad.length ? summary('node_modules', bad) : 'node_modules: ok');
      if (bad.length) {
        app.damaged.push(summary('node_modules', bad));
        app.broken.push(...bases.filter((b) => fs.existsSync(b)));
        install = true;
      }
    }
    if (install) {
      let command = app.run + ' install --frozen-lockfile';
      if (pm === 'npm') command = has(dir, 'package-lock.json') ? 'npm ci' : 'npm install';
      app.steps.push({ command });
    }
  }
  const found = await Promise.all(tools.map(version));
  tools.forEach((tool, i) => {
    note(tool + ': ' + (found[i] || 'not found'));
    if (!found[i]) app.blocked.push(tool);
  });
  return app;
}

async function scan(repo) {
  const apps = [];
  const checks = ['Checked at ' + new Date().toLocaleTimeString()];
  const found = await Promise.all((await appDirs(repo)).map((dir) => inspect(repo, dir)));
  const job = jobs.get(repo);
  for (const app of found) {
    const result = (job && job.results[app.rel]) || null;
    checks.push(...app.checks);
    apps.push({
      rel: app.rel,
      framework: app.framework,
      missing: app.missing,
      damaged: app.damaged,
      blocked: app.blocked,
      ready: !app.missing.length && !app.damaged.length && !app.blocked.length && !(result && result.ok === false),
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

function portOpen(url) {
  return new Promise((resolve) => {
    const target = new URL(url);
    const socket = net.connect({ host: target.hostname.replace(/^\[|\]$/g, ''), port: Number(target.port) });
    const done = (open) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(1500, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

async function httpStatus(url) {
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(HTTP_TIMEOUT_MS) });
    if (res.body) await res.body.cancel();
    return res.status;
  } catch (e) {
    return 0;
  }
}

async function startTest(job, command, cwd, electron, onText) {
  let url = '';
  let ready = false;
  let broken = false;
  let failure = '';
  let exitCode;
  const child = launch(job, command, cwd, (text) => {
    const match = URL_RE.exec(text);
    if (match && !url) url = match[0].replace('0.0.0.0', 'localhost');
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
    else passed = url ? await portOpen(url) : ready;
  }
  if (passed && url && !electron && !job.cancelled) {
    onText('waiting for a response from ' + url);
    const status = await httpStatus(url);
    if (!status) failure = 'test failed: port is open but there was no response';
    else if (status >= 500) failure = 'test failed: server answered HTTP ' + status;
  }
  const ok = passed && !broken && !failure && exitCode === undefined;
  if (exitCode === undefined) killTree(child);
  if (ok) return { ok, text: electron ? 'test passed: stayed running' : 'test passed' };
  if (failure) return { ok, text: failure };
  if (broken) return { ok, text: 'test failed: startup error, see the log' };
  if (exitCode === 0 && electron) return { ok, text: 'test failed: closed early, another copy may be running' };
  if (exitCode !== undefined) return { ok, text: 'test failed: exited with code ' + exitCode };
  return { ok, text: 'test failed: no ready signal' };
}

async function startCommand(repo, app) {
  if (has(app.dir, 'artisan')) return 'php artisan serve';
  if (!app.electron) {
    const planned = planLaunch(repo, [app.dir]).items[0];
    return planned ? planned.command : '';
  }
  const pkg = (await readJson(path.join(app.dir, 'package.json'))) || {};
  const name = ['start', 'dev'].find((n) => pkg.scripts && pkg.scripts[n]);
  return name ? app.run + ' run ' + name : '';
}

async function removeInstalled(targets, onText) {
  if (targets.some((t) => samePath(t, SELF_MODULES))) {
    throw new Error('ES Code cannot delete its own node_modules while running. Quit it and reinstall from a terminal.');
  }
  for (const target of targets) {
    onText('deleting ' + target);
    try {
      await rawFs.promises.rm(target, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
    } catch (e) {
      throw new Error('Could not delete ' + target + '. Close anything that is running from this project. ' + e.message);
    }
  }
}

async function prepare(repo, rel, job, clean, onText) {
  const dir = path.resolve(repo, rel);
  let app = await inspect(repo, dir);
  app.checks.forEach(onText);
  if (app.blocked.length) throw new Error('Install these first: ' + app.blocked.join(', '));
  const targets = clean
    ? ['node_modules', 'vendor']
        .filter((name) => has(dir, name) && has(dir, name === 'vendor' ? 'composer.json' : 'package.json'))
        .map((name) => path.join(dir, name))
    : app.broken;
  if (targets.length) {
    await removeInstalled(targets, onText);
    app = await inspect(repo, dir);
  }
  for (const step of app.steps) {
    if (job.cancelled) return;
    if (step.copyEnv) {
      onText('copying .env.example to .env');
      fs.copyFileSync(path.join(dir, '.env.example'), path.join(dir, '.env'), fs.constants.COPYFILE_EXCL);
    } else if (step.database) {
      onText('creating ' + step.database);
      fs.mkdirSync(path.dirname(step.database), { recursive: true });
      fs.closeSync(fs.openSync(step.database, 'a'));
    } else if (!step.onlyIfNoKey || needsKey(dir)) {
      onText('$ ' + step.command);
      if (!(await install(job, step.command, dir, onText))) {
        if (job.cancelled) return;
        throw new Error('"' + step.command + '" failed');
      }
    }
  }
  if (job.cancelled) return;
  if (app.steps.length) {
    const after = await inspect(repo, dir);
    const left = after.missing.concat(after.damaged);
    if (left.length) {
      throw new Error('Still broken after install: ' + left.join(', ') + '. If pnpm blocked build scripts, run "pnpm approve-builds".');
    }
  }
  const command = await startCommand(repo, app);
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

async function run(repo, rels, clean, emit) {
  const existing = jobs.get(repo);
  if (existing && existing.running) return;
  const job = { running: true, cancelled: false, child: null, current: '', log: [], results: {} };
  jobs.set(repo, job);
  const onText = (text) => {
    const line = text.trimEnd();
    if (!line) return;
    job.log.push(line);
    if (job.log.length > MAX_LOG) job.log.shift();
    emit({ repo, line });
  };
  try {
    const known = new Set((await appDirs(repo)).map((d) => relOf(repo, d)));
    for (const rel of rels.filter((r) => known.has(r))) {
      if (job.cancelled) break;
      job.current = rel;
      emit({ repo, refresh: true });
      try {
        await prepare(repo, rel, job, clean, onText);
      } catch (e) {
        job.results[rel] = { ok: false, text: e.message };
        onText(e.message);
        break;
      }
    }
  } finally {
    onText(job.cancelled ? 'Cancelled.' : 'Finished.');
    job.running = false;
    job.current = '';
    emit({ repo, refresh: true });
  }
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