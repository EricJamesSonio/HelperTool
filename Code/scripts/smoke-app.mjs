import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const built = path.join(root, 'dist', 'win-unpacked');
const packaged = process.argv.includes('--packaged');
const PORT = 9339;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Runs inside the app's main process
async function inApp(packaged) {
  const req = (id) => process.mainModule.require(id);
  const { app, BrowserWindow, ipcMain } = req('electron');
  const fs = req('fs');
  const path = req('path');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const fails = [];
  const warns = [];
  await app.whenReady();
  const appDir = app.getAppPath();

  const findWindow = () => BrowserWindow.getAllWindows()
    .find((w) => w.webContents.getURL().endsWith('renderer/index.html'));
  const booted = async (win) => {
    for (let i = 0; i < 60; i += 1) {
      await wait(500);
      try {
        const ok = await win.webContents.executeJavaScript(
          "!!document.getElementById('app') && !document.getElementById('appLoadingOverlay')");
        if (ok) return true;
      } catch (_) {}
    }
    return false;
  };

  let win = null;
  for (let i = 0; i < 60 && !win; i += 1) {
    await wait(500);
    win = findWindow();
  }
  if (!win || !(await booted(win))) {
    return { fails: ['App window never finished loading'], warns, skipped: [], tools: 0 };
  }

  let current = 'startup';
  win.webContents.on('console-message', (e, level, message) => {
    const lv = e && e.level !== undefined ? e.level : level;
    const msg = e && e.message !== undefined ? e.message : message;
    if (lv === 'error' || lv === 3) fails.push('[' + current + '] ' + msg);
  });
  win.webContents.reload();
  await wait(1000);
  await booted(win);
  await wait(10000);

  const features = await win.webContents.executeJavaScript('window.electronAPI.featuresGet()');

  const names = await win.webContents.executeJavaScript(
    "[...document.querySelectorAll('.tools-sidebar-item')].map((el) => el.textContent.trim().replace(/\\s+/g, ' ').slice(0, 40))");
  if (!names.length) fails.push('No tools found in the sidebar');
  for (let i = 0; i < names.length; i += 1) {
    current = names[i];
    await win.webContents.executeJavaScript(
      "document.querySelectorAll('.tools-sidebar-item')[" + i + "].click()");
    await wait(2500);
  }
  current = 'after tools';

  // Feature flags behind each channel group, matching FEATURE_IPC in main.js
  const flagsFor = {
    apiTool: ['apiTool', 'swagger'],
    symbolIndex: ['symbolIndex'],
    canvas: ['canvasTool'],
    loc: ['locDetector'],
    dbInspector: ['dbInspector'],
    'team-activity': ['teamActivityTool'],
    blueprint: ['blueprintLibraryTool'],
    kit: ['blueprintLibraryTool'],
    motherbox: ['blueprintLibraryTool'],
    docker: ['dockerTool'],
    env: ['envManager'],
    gmail: ['gmailTool', 'codebbaseChat'],
    github: ['githubExplorer'],
    automation: ['automationSketch'],
    codebaseChat: ['codebbaseChat'],
    chat: ['codebbaseChat'],
    graphify: ['graphify'],
  };
  const groupOf = (channel) => (channel.startsWith('apiTool') ? 'apiTool' : channel.split(':')[0]);
  const isDisabled = (group) => {
    const flags = flagsFor[group];
    return !!(features && flags && flags.every((id) => features[id] === false));
  };

  const handlers = ipcMain._invokeHandlers;
  const preload = fs.readFileSync(path.join(appDir, 'preload.js'), 'utf-8');
  const groups = new Map();
  for (const match of preload.matchAll(/ipcRenderer\.invoke\(\s*'([^']+)'/g)) {
    const group = groupOf(match[1]);
    if (!groups.has(group)) groups.set(group, new Set());
    groups.get(group).add(match[1]);
  }
  const skipped = [];
  if (!handlers) warns.push('Could not read the handler list, so handlers were not checked');
  else {
    for (const [group, channels] of groups) {
      const missing = [...channels].filter((c) => !handlers.has(c));
      if (!missing.length) continue;
      if (isDisabled(group)) skipped.push(group);
      else if (missing.length === channels.size && channels.size > 1) {
        fails.push('No handlers at all for: ' + group);
      } else {
        for (const c of missing) warns.push('No handler: ' + c);
      }
    }
  }

  // Packaged only: every production dependency must exist inside the package
  if (packaged) {
    const find = (from, name) => {
      let dir = from;
      while (dir.length >= appDir.length) {
        const candidate = path.join(dir, 'node_modules', name);
        if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
        dir = path.dirname(dir);
      }
      return null;
    };
    const seen = new Set();
    const queue = [appDir];
    while (queue.length) {
      const dir = queue.shift();
      if (seen.has(dir)) continue;
      seen.add(dir);
      const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8'));
      for (const name of Object.keys(pkg.dependencies || {})) {
        if (pkg.optionalDependencies && pkg.optionalDependencies[name]) continue;
        const found = find(dir, name);
        if (found) queue.push(found);
        else fails.push('Missing package: ' + name + ' (needed by ' + pkg.name + ')');
      }
    }
  }

  // Every backend module must load
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js') && !/preload|_test/i.test(entry.name)) {
        try {
          req(full);
        } catch (err) {
          if (/Unexpected token 'export'|import statement outside/.test(err.message)) continue;
          const line = path.relative(appDir, full) + ': ' + err.message.split('\n')[0];
          if (/Cannot find (module|package)/.test(err.message)) fails.push(line);
          else warns.push(line);
        }
      }
    }
  };
  for (const dir of ['ipc', 'services', 'utils', 'database']) walk(path.join(appDir, dir));

  return { fails, warns, skipped, tools: names.length };
}

async function connect() {
  for (let i = 0; i < 60; i += 1) {
    await sleep(500);
    try {
      const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
      const ws = new WebSocket(list[0].webSocketDebuggerUrl);
      await new Promise((resolve, reject) => {
        ws.onopen = resolve;
        ws.onerror = reject;
      });
      return ws;
    } catch (_) {}
  }
  throw new Error('Could not connect to the app. Quit ES Code from the tray and try again.');
}

function evaluate(ws, expression) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Smoke test timed out')), 300000);
    ws.onclose = () => reject(new Error('App closed during the test. Is ES Code already running?'));
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id !== 1) return;
      clearTimeout(timer);
      const details = msg.result && msg.result.exceptionDetails;
      if (msg.error || details) reject(new Error(JSON.stringify(msg.error || details)));
      else resolve(msg.result.result.value);
    };
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
}

function launch() {
  if (!packaged) {
    const electron = createRequire(import.meta.url)('electron');
    return { child: spawn(electron, ['--inspect=' + PORT, '.'], { cwd: root }), temp: null };
  }
  if (!fs.existsSync(built)) throw new Error('No build found. Run: pnpm run build:win');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'escode-smoke-'));
  fs.cpSync(built, temp, { recursive: true });
  return { child: spawn(path.join(temp, 'ES Code.exe'), ['--inspect=' + PORT], { cwd: temp }), temp };
}

async function main() {
  console.log('--- Unit tests ---');
  const unit = spawnSync(process.execPath, ['--test', 'tests/*.test.mjs'], { cwd: root, stdio: 'inherit' });

  console.log('--- ' + (packaged ? 'Packaged app' : 'App from source') + ' ---');
  const { child, temp } = launch();
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });

  let result;
  let ws;
  try {
    ws = await connect();
    result = await evaluate(ws, '(' + inApp.toString() + ')(' + packaged + ')');
  } finally {
    if (ws) {
      ws.onclose = null;
      ws.send(JSON.stringify({ id: 2, method: 'Runtime.evaluate', params: { expression: "process.mainModule.require('electron').app.exit(0)" } }));
      await sleep(1000);
      ws.close();
    }
    await sleep(3000);
    child.kill();
    if (temp) {
      try {
        fs.rmSync(temp, { recursive: true, force: true });
      } catch (_) {}
    }
  }

  const mainErrors = output.split(/\r?\n/).filter((l) =>
    /Failed to register|Cannot find (module|package)|Uncaught exception|Unhandled rejection/i.test(l));
  const fails = [...new Set([...result.fails, ...mainErrors])];

  const report = [
    'Mode: ' + (packaged ? 'packaged' : 'source'),
    'Tools opened: ' + result.tools,
    'Skipped (disabled): ' + (result.skipped.join(', ') || 'none'),
    'FAILURES (' + fails.length + ')',
    ...fails,
    'WARNINGS (' + result.warns.length + ')',
    ...result.warns,
    'APP: ' + (fails.length ? 'FAIL' : 'PASS'),
    'UNIT TESTS: ' + (unit.status === 0 ? 'PASS' : 'FAIL (see the output above)'),
  ].join('\n');
  fs.writeFileSync(path.join(root, 'test-report.txt'), report);
  console.log(report);
  process.exitCode = fails.length || unit.status !== 0 ? 1 : 0;
}

main().catch((err) => {
  console.error('APP: FAIL - ' + err.message);
  process.exitCode = 1;
});