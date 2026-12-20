import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const extra7 = require('../services/security/auditExtra7.js');

function runTest(id, files, profile) {
  const corpus = Object.entries(files).map(([rel, text]) => ({
    rel,
    lines: text.split(/\r?\n/),
    isTest: rel.includes('/tests/') || rel.startsWith('tests/'),
  }));
  const helpers = {
    finding: (item) => item,
    na: (reason) => ({ status: 'na', findings: [], reason }),
    outcome: (findings) => ({ status: findings.length ? 'fail' : 'pass', findings }),
  };
  const tests = extra7.createTests(helpers);
  const def = tests.find((item) => item.id === id);
  assert.ok(def, 'missing test ' + id);
  return def.run({ corpus, profile });
}

test('electron window preferences flag unsafe web settings', async () => {
  const out = await runTest(
    'electron-window-config',
    {
      'main.js': [
        'const win = new BrowserWindow({ webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false, webviewTag: true } });',
      ].join('\n'),
    },
    { appType: 'electron', capabilities: { electron: true } }
  );
  assert.equal(out.status, 'fail');
  assert.ok(out.findings.some((item) => item.title.includes('webviewTag') && item.severity === 'high'));
  assert.ok(out.findings.some((item) => item.title.includes('sandbox') && item.severity === 'medium'));
});

test('electron tests are not applicable to a normal web app', async () => {
  const out = await runTest('electron-window-config', { 'main.js': 'const x = 1;' }, { appType: 'web', capabilities: { httpRequired: true } });
  assert.equal(out.status, 'na');
});

test('raw ipcRenderer exposure is flagged but a narrow bridge passes', async () => {
  const raw = await runTest(
    'electron-ipc-boundary',
    { 'preload.js': "contextBridge.exposeInMainWorld('api', ipcRenderer);" },
    { capabilities: { electron: true } }
  );
  assert.equal(raw.status, 'fail');
  assert.equal(raw.findings[0].severity, 'high');

  const narrow = await runTest(
    'electron-ipc-boundary',
    { 'preload.js': "contextBridge.exposeInMainWorld('api', { ping: () => ipcRenderer.invoke('app:ping') });" },
    { capabilities: { electron: true } }
  );
  assert.equal(narrow.status, 'pass');
});

test('dynamic shell and load targets are marked for review', async () => {
  const out = await runTest(
    'electron-ipc-boundary',
    {
      'main.js': [
        "shell.openExternal(req.query.url);",
        "win.loadURL('http://example.test/app');",
        'win.webContents.on("will-attach-webview", () => {});',
      ].join('\n'),
      'preload.js': "contextBridge.exposeInMainWorld('api', ipcRenderer);",
    },
    { capabilities: { electron: true } }
  );
  assert.ok(out.findings.some((item) => item.title.includes('Shell.openExternal') && item.confidence === 'review'));
  assert.ok(out.findings.some((item) => item.title.includes('HTTP URL')));
});

test('renderer CSP checks report a missing or weak policy', async () => {
  const missing = await runTest(
    'electron-renderer-csp',
    { 'index.html': '<!doctype html><html><body>Hello</body></html>' },
    { capabilities: { electron: true } }
  );
  assert.equal(missing.status, 'fail');
  assert.equal(missing.findings[0].severity, 'low');

  const weak = await runTest(
    'electron-renderer-csp',
    { 'index.html': '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'unsafe-inline\'">' },
    { capabilities: { electron: true } }
  );
  assert.equal(weak.status, 'fail');
  assert.equal(weak.findings[0].severity, 'medium');

  const strict = await runTest(
    'electron-renderer-csp',
    { 'index.html': '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'">' },
    { capabilities: { electron: true } }
  );
  assert.equal(strict.status, 'pass');
});

test('offline cache checks ignore public caches and flag API responses', async () => {
  const ok = await runTest(
    'offline-cache-exposure',
    { 'sw.js': "self.addEventListener('fetch', () => {});" },
    { capabilities: { offline: true, serviceWorker: true } }
  );
  assert.equal(ok.status, 'pass');

  const bad = await runTest(
    'offline-cache-exposure',
    { 'sw.js': "const cache = await caches.open('api');\nawait cache.addAll(['/api/orders']);" },
    { capabilities: { offline: true, serviceWorker: true } }
  );
  assert.equal(bad.status, 'fail');
  assert.equal(bad.findings[0].severity, 'medium');

  const noOffline = await runTest('offline-cache-exposure', { 'app.js': 'console.log(1);' }, { appType: 'web', capabilities: { httpRequired: true } });
  assert.equal(noOffline.status, 'na');
});
