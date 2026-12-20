import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const engineDir = path.join(root, 'security-crawler', 'engine');
const exeName = process.platform === 'win32' ? 'security-crawler.exe' : 'security-crawler';
const argv = process.argv.slice(2);

function argValue(name) {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : '';
}

function findPython() {
  const options = process.platform === 'win32'
    ? [['py', ['-3']], ['python', []]]
    : [['python3', []], ['python', []]];
  for (const [cmd, pre] of options) {
    const res = spawnSync(cmd, [...pre, '--version'], { encoding: 'utf8', windowsHide: true });
    if (res.status === 0) return { cmd, pre };
  }
  return null;
}

function findInstalled() {
  const dist = path.join(root, 'dist');
  if (!fs.existsSync(dist)) return null;
  const wanted = new Set(['security-crawler', 'security-crawler.exe']);
  const stack = [dist];
  let best = null;
  while (stack.length) {
    const dir = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'build') continue;
        stack.push(full);
      } else if (wanted.has(entry.name) && full.toLowerCase().includes(`${path.sep}resources${path.sep}`.toLowerCase())) {
        if (!best || entry.name.endsWith('.exe')) best = full;
      }
    }
  }
  return best;
}

function resolveLauncher() {
  const explicitExe = argValue('--exe');
  if (explicitExe) {
    const full = path.resolve(explicitExe);
    if (!fs.existsSync(full)) throw new Error('The executable passed to --exe does not exist: ' + full);
    return { command: full, args: [], cwd: path.dirname(full), label: 'explicit executable' };
  }
  if (argv.includes('--installed')) {
    const installed = findInstalled();
    if (!installed) {
      throw new Error(
        'No packaged security crawler was found under Code/dist. Run "npm run build:win" first, or test the source engine with "--python".'
      );
    }
    return { command: installed, args: [], cwd: path.dirname(installed), label: 'installed executable' };
  }
  if (!argv.includes('--python')) {
    const built = path.join(root, 'security-crawler', 'dist', 'security-crawler', exeName);
    if (fs.existsSync(built)) return { command: built, args: [], cwd: path.dirname(built), label: 'bundled executable' };
  }
  const python = findPython();
  if (!python) throw new Error('Python 3 was not found. Build the bundled crawler or install Python to run this smoke test.');
  return {
    command: python.cmd,
    args: [...python.pre, path.join(engineDir, 'main.py')],
    cwd: engineDir,
    label: 'Python source engine',
  };
}

function startEngine(launcher) {
  const child = spawn(launcher.command, launcher.args, {
    cwd: launcher.cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  const pending = new Map();
  const queued = [];
  let sequence = 0;
  let ready = false;
  let readyInfo = null;
  let stderr = '';
  let stdoutErrors = [];
  let closed = false;
  let failure = null;
  let timer = setTimeout(() => finish(new Error('The crawler did not become ready within 20 seconds.')), 20000);

  const failAll = (err) => {
    if (failure) return;
    failure = err;
    for (const item of queued.splice(0)) item.reject(err);
    for (const [, item] of pending) item.reject(err);
    pending.clear();
  };

  function finish(err) {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    if (err) failAll(err);
    try {
      child.kill();
    } catch {
      // Ignore a process that already exited.
    }
  }

  function send(message, resolve, reject) {
    try {
      child.stdin.write(JSON.stringify(message) + '\n');
      pending.set(message.requestId, { resolve, reject });
    } catch (err) {
      reject(err);
    }
  }

  child.on('error', (err) => finish(err));
  child.stderr.on('data', (chunk) => {
    stderr += String(chunk);
    if (stderr.length > 8000) stderr = stderr.slice(-8000);
  });
  const lines = readline.createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      stdoutErrors.push(line);
      return;
    }
    if (message.type === 'ready') {
      if (!message.ok) {
        finish(new Error('The crawler failed to load: ' + (message.message || 'unknown error') + '\n' + stderr));
        return;
      }
      ready = true;
      readyInfo = message;
      for (const item of queued.splice(0)) send(item.message, item.resolve, item.reject);
      return;
    }
    if (message.type === 'result' || message.type === 'error') {
      const item = pending.get(message.requestId);
      if (!item) return;
      pending.delete(message.requestId);
      if (message.type === 'error') item.reject(new Error(message.message || message.code || 'Crawler error'));
      else item.resolve(message);
    }
  });
  child.on('close', (code, signal) => {
    if (!closed) {
      const detail = stderr.trim() ? '\n' + stderr.trim().slice(-2000) : '';
      finish(new Error('The crawler exited early (code ' + code + ', signal ' + signal + ').' + detail));
    }
  });

  function request(operation, payload) {
    return new Promise((resolve, reject) => {
      if (failure) {
        reject(failure);
        return;
      }
      sequence += 1;
      const message = { type: 'request', requestId: 'smoke-' + sequence, operation, payload };
      if (!ready) queued.push({ message, resolve, reject });
      else send(message, resolve, reject);
    });
  }

  async function close() {
    if (closed) return;
    try {
      child.stdin.end();
    } catch {
      // Ignore.
    }
    await new Promise((resolve) => {
      const done = () => resolve();
      child.once('close', done);
      setTimeout(() => {
        try {
          child.kill();
        } catch {
          // Ignore.
        }
        resolve();
      }, 1500);
    });
    closed = true;
    clearTimeout(timer);
  }

  return { request, close, getReady: () => readyInfo, getStderr: () => stderr, getStdoutErrors: () => stdoutErrors };
}

function write(res, status, type, body, headers) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...(headers || {}) });
  res.end(body);
}

function startFixture() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const route = url.pathname;
    if (route === '/') {
      return write(
        res,
        200,
        'text/html; charset=utf-8',
        '<!doctype html><html><head><title>Smoke</title></head><body>' +
          '<a href="/about">About</a>' +
          '<a href="/item?id=1">Item</a>' +
          '<a href="/sqli?id=1">SQL</a>' +
          '<a href="/file?path=index">File</a>' +
          '<form action="/search" method="get"><input name="q"></form>' +
          '<script src="/app.js"></script>' +
          '</body></html>'
      );
    }
    if (route === '/about') {
      return write(res, 200, 'text/html; charset=utf-8', '<!doctype html><html><body><h1>About</h1><a href="/">Home</a></body></html>');
    }
    if (route === '/app.js') {
      return write(res, 200, 'application/javascript', "fetch('/api/hello').then((r) => r.json());\n");
    }
    if (route === '/api/hello') {
      return write(res, 200, 'application/json', '{"ok":true}');
    }
    if (route === '/search') {
      return write(res, 200, 'text/html; charset=utf-8', '<!doctype html><html><body><p>Search</p></body></html>');
    }
    if (route === '/item') {
      const id = url.searchParams.get('id') || '';
      if (id.includes("'")) {
        return write(res, 400, 'application/json', JSON.stringify({ error: 'Invalid `prisma.user.findUnique()` invocation' }));
      }
      return write(res, 200, 'application/json', '{"ok":true}');
    }
    if (route === '/sqli') {
      const id = url.searchParams.get('id') || '';
      if (id.includes("'")) {
        return write(res, 500, 'text/plain', 'You have an error in your SQL syntax; check the manual');
      }
      return write(res, 200, 'application/json', '{"ok":true}');
    }
    if (route === '/file') {
      if ((url.searchParams.get('path') || '').includes('etc/passwd')) {
        return write(res, 200, 'text/plain', 'root:x:0:0:root:/root:/bin/sh\n');
      }
      return write(res, 200, 'text/plain', '[fonts]\n');
    }
    return write(res, 404, 'application/json', '{"error":"not found"}');
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({ server, base: `http://127.0.0.1:${address.port}` });
    });
  });
}

async function main() {
  const launcher = resolveLauncher();
  console.log('Testing security crawler with ' + launcher.label + ': ' + launcher.command + ' ' + launcher.args.join(' '));
  const fixture = await startFixture();
  const engine = startEngine(launcher);
  try {
    const ping = await engine.request('ping', {});
    assert.equal(ping.payload.pong, true);
    assert.equal(ping.payload.version !== undefined, true);
    console.log('Ping OK (version ' + ping.payload.version + ').');

    const crawlMessage = await engine.request('crawl', {
      baseUrl: fixture.base,
      allowedOrigins: [fixture.base],
      limits: {
        maxRequests: 90,
        maxPages: 8,
        maxDepth: 2,
        maxJs: 5,
        maxEndpoints: 8,
        maxTargets: 8,
        timeSec: 20,
        requestTimeout: 4,
      },
    });
    const result = crawlMessage.payload;
    assert.ok(result.pages.length >= 2, 'expected to crawl at least two pages');
    assert.ok(result.endpoints.some((item) => item.url.endsWith('/api/hello') && item.status === 200), 'expected the JS fetch endpoint to be discovered');
    assert.ok(result.params.some((item) => item.url.endsWith('/file') && item.keys.includes('path')), 'expected the file path parameter to be discovered');
    assert.ok(result.stats.sqli >= 1, 'expected SQL probing to run');
    assert.equal(result.stats.traversal, 0, 'baseline content must stop false-positive traversal probes');

    const sqlFindings = result.probes.filter((item) => item.kind === 'sqli');
    assert.equal(sqlFindings.length, 1, 'expected exactly one confirmed SQL injection finding');
    assert.ok(sqlFindings[0].url.endsWith('/sqli'), 'expected the SQL finding on /sqli');
    assert.ok(!result.probes.some((item) => item.url.endsWith('/item') && item.kind === 'sqli'), 'Prisma validation errors must not be reported as SQL injection');
    assert.ok(!result.probes.some((item) => item.kind === 'traversal'), 'file content in the baseline must not trigger a traversal finding');
    console.log(
      'Crawl smoke OK: ' +
        result.pages.length +
        ' page(s), ' +
        result.endpoints.length +
        ' endpoint(s), ' +
        result.probes.length +
        ' finding(s), ' +
        result.requests +
        ' request(s).'
    );
  } finally {
    await engine.close();
    await new Promise((resolve) => fixture.server.close(resolve));
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
