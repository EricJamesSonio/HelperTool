import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { detectStack, projectRoots } = require('../services/security/engine.js');
const { runAudit } = require('../services/security/audit.js');
const authDetector = require('../services/security/detect/authDetector.js');

function makeRepo(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-detect-'));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return root;
}

function makeElectronRepo() {
  return makeRepo({
    'package.json': JSON.stringify({
      name: 'desktop-app',
      main: 'main.js',
      dependencies: { electron: '^30.0.0' },
    }),
    'main.js': [
      "const { app, BrowserWindow } = require('electron');",
      "app.whenReady().then(() => new BrowserWindow({ webPreferences: { contextIsolation: true, sandbox: false, webviewTag: true } }));",
    ].join('\n'),
    'preload.js': "const { contextBridge, ipcRenderer } = require('electron');\ncontextBridge.exposeInMainWorld('api', ipcRenderer);",
    'index.html': '<!doctype html><html><body>Desktop</body></html>',
    'public/manifest.webmanifest': JSON.stringify({ name: 'Desktop', display: 'standalone' }),
    'public/sw.js': "self.addEventListener('fetch', () => {});",
  });
}

function makeMonorepo() {
  return makeRepo({
    'apps/web/package.json': JSON.stringify({
      name: 'web',
      dependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' },
      devDependencies: { vite: '^6.0.0' },
    }),
    'apps/web/src/App.jsx': 'export default function App() { return <div>Hello</div>; }',
    'apps/web/src/pages/api/customers.ts': 'export default function handler(req, res) { res.json([]); }',
    'apps/api/requirements.txt': 'fastapi==0.110.0\nuvicorn==0.29.0\n',
    'apps/api/main.py': [
      'from fastapi import FastAPI',
      'app = FastAPI()',
      '@app.get("/health")',
      'def health():',
      '    return {"ok": True}',
      '@app.post("/items")',
      'def create_item():',
      '    return {}',
    ].join('\n'),
  });
}

test('project roots and nested web/API detection work for a monorepo', (t) => {
  const root = makeMonorepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const roots = projectRoots(root).map((item) => path.relative(root, item).replace(/\\/g, '/') || '.');
  assert.deepEqual(roots, ['.', 'apps/api', 'apps/web']);

  const profile = detectStack(root);
  assert.equal(profile.frontend.framework, 'react');
  assert.equal(profile.backend.framework, 'fastapi');
  assert.equal(profile.backend.language, 'python');
  assert.equal(profile.appType, 'web');
  assert.equal(profile.capabilities.httpRequired, true);
  assert.equal(profile.capabilities.monorepo, true);
  assert.deepEqual(profile.projectFolders, ['.', 'apps/api', 'apps/web']);
  assert.ok(profile.surface.endpoints.some((item) => item.method === 'GET' && item.path === '/health' && item.file === 'apps/api/main.py'));
  assert.ok(profile.surface.endpoints.some((item) => item.method === 'POST' && item.path === '/items' && item.file === 'apps/api/main.py'));
  assert.ok(profile.surface.endpoints.some((item) => item.path === '/api/customers' && item.file.endsWith('apps/web/src/pages/api/customers.ts')));
});

test('an Electron app reports Electron and offline capabilities', (t) => {
  const root = makeElectronRepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const profile = detectStack(root);
  assert.equal(profile.appType, 'electron');
  assert.equal(profile.capabilities.electron, true);
  assert.equal(profile.capabilities.httpRequired, false);
  assert.equal(profile.capabilities.offline, true);
  assert.equal(profile.capabilities.pwa, true);
  assert.equal(profile.capabilities.serviceWorker, true);
  assert.equal(profile.electron.present, true);
  assert.equal(profile.electron.main, 'main.js');
  assert.ok(profile.electron.preloads.includes('preload.js'));
  assert.equal(profile.offline.pwa, true);
  assert.ok(profile.offline.serviceWorkers.includes('public/sw.js'));
});

test('an API-only backend is classified as api and requires HTTP testing', (t) => {
  const root = makeRepo({
    'package.json': JSON.stringify({ name: 'api', dependencies: { express: '^4.19.0' } }),
    'server.js': "const express = require('express');\nconst app = express();\napp.get('/users', (req, res) => res.json([]));",
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const profile = detectStack(root);
  assert.equal(profile.frontend.framework, 'unknown');
  assert.equal(profile.backend.framework, 'express');
  assert.equal(profile.appType, 'api');
  assert.equal(profile.capabilities.httpRequired, true);
  assert.ok(profile.surface.endpoints.some((item) => item.method === 'GET' && item.path === '/users' && item.file === 'server.js'));
});

test('runAudit makes live checks not applicable for Electron and skips them for a web API without a target', async (t) => {
  const electronRoot = makeElectronRepo();
  const webRoot = makeMonorepo();
  t.after(() => {
    fs.rmSync(electronRoot, { recursive: true, force: true });
    fs.rmSync(webRoot, { recursive: true, force: true });
  });

  const electronProfile = detectStack(electronRoot);
  const electronReport = await runAudit({
    repoPath: electronRoot,
    profile: electronProfile,
    settings: { targetUrl: '', safeMode: true, confirmedHosts: [] },
    extraOrigins: [],
  });
  assert.equal(electronReport.stack.appType, 'electron');
  assert.equal(electronReport.stack.electron, true);
  const dynHeaders = electronReport.tests.find((item) => item.id === 'dyn-headers');
  assert.equal(dynHeaders.status, 'na');
  assert.match(dynHeaders.reason, /electron app has no HTTP target/);
  for (const item of electronReport.tests.filter((testItem) => testItem.kind === 'dynamic')) {
    assert.equal(item.status, 'na', item.id + ' should be not applicable');
  }
  assert.ok(electronReport.notCovered.some((item) => /Not applicable to the detected electron app/.test(item.reason)));
  assert.equal(electronReport.tests.find((item) => item.id === 'electron-window-config').status, 'fail');
  assert.equal(electronReport.tests.find((item) => item.id === 'electron-ipc-boundary').status, 'fail');

  const webProfile = detectStack(webRoot);
  const webReport = await runAudit({
    repoPath: webRoot,
    profile: webProfile,
    settings: { targetUrl: '', safeMode: true, confirmedHosts: [] },
    extraOrigins: [],
  });
  const webDynHeaders = webReport.tests.find((item) => item.id === 'dyn-headers');
  assert.equal(webDynHeaders.status, 'skip');
  assert.match(webDynHeaders.reason, /No target URL was found/);
});

test('NestJS JWT with passport is detected as JWT auth', (t) => {
  const root = makeRepo({
    'package.json': JSON.stringify({
      dependencies: {
        '@nestjs/jwt': '^10.0.0',
        passport: '^0.7.0',
        'passport-jwt': '^4.0.0',
      },
    }),
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const auth = authDetector.detect(root);
  assert.equal(auth.mechanism, 'jwt');
  assert.equal(auth.library, '@nestjs/jwt');
});

test('runAudit records a failed backend start and matches the backend failure', async (t) => {
  const root = makeMonorepo();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const profile = detectStack(root);
  const report = await runAudit({
    repoPath: root,
    profile,
    settings: { targetUrl: '', safeMode: true, confirmedHosts: [] },
    extraOrigins: [],
    launch: {
      started: [
        { label: 'frontend', command: 'npm run dev', url: '' },
        { label: 'backend', command: 'npm run dev', url: '' },
      ],
      failures: [
        '"npm run dev" in frontend stopped early.',
        '"npm run dev" in backend stopped early.',
      ],
    },
  });
  const item = report.notCovered.find((entry) => /Backend live checks/.test(entry.title));
  assert.ok(item);
  assert.match(item.reason, /in backend stopped early/);
  assert.ok(!/in frontend/.test(item.reason));
});
