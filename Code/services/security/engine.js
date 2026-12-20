'use strict';

const fs = require('fs');
const path = require('path');
const stackDetector = require('./detect/stackDetector');
const dbDetector = require('./detect/dbDetector');
const authDetector = require('./detect/authDetector');
const envReader = require('./detect/envReader');
const surfaceDiscovery = require('./detect/surfaceDiscovery');

const PROJECT_MARKERS = [
  'package.json',
  'composer.json',
  'requirements.txt',
  'pyproject.toml',
  'Pipfile',
  'go.mod',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'Cargo.toml',
  'Gemfile',
  'mix.exs',
];
const SKIP_ROOT_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.svelte-kit', 'vendor',
  '.venv', 'venv', '__pycache__', 'target', 'bin', 'obj', 'tests', 'test', 'fixtures', 'docs', 'examples',
  'samples', 'public', 'assets', 'static', '.github', '.vscode', '.idea',
]);
const MAX_ROOT_DEPTH = 2;
const MAX_ENDPOINTS = 500;

function confidenceFor(value, strongSignal) {
  if (!value || value === 'unknown' || value === 'none-found') return 0.2;
  return strongSignal ? 0.9 : 0.6;
}

function hasProjectMarker(dir) {
  for (const name of PROJECT_MARKERS) {
    if (fs.existsSync(path.join(dir, name))) return true;
  }
  try {
    const entries = fs.readdirSync(dir);
    return entries.some((name) => /\.(?:csproj|fsproj)$/i.test(name));
  } catch (e) {
    return false;
  }
}

function projectRoots(repoPath) {
  const roots = [repoPath];
  const seen = new Set([path.resolve(repoPath)]);
  function scan(dir, depth) {
    if (depth > MAX_ROOT_DEPTH) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || SKIP_ROOT_DIRS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const resolved = path.resolve(full);
      if (seen.has(resolved)) continue;
      seen.add(resolved);
      if (hasProjectMarker(full)) roots.push(full);
      scan(full, depth + 1);
    }
  }
  scan(repoPath, 0);
  return roots;
}

function folderOf(repoPath, dir) {
  return path.relative(repoPath, dir).split(path.sep).join('/');
}

function withFolder(folder, list) {
  return folder ? list.map((item) => folder + '/' + item) : list;
}

function unique(list) {
  return Array.from(new Set(list));
}

function hasTemplateUi(parts) {
  const candidates = ['templates', 'views', 'resources/views', 'app/templates', 'public/index.html', 'index.html', 'src/index.html'];
  for (const part of parts) {
    if (part.stack.frontend.framework !== 'unknown') return true;
    for (const rel of candidates) {
      if (fs.existsSync(path.join(part.root, rel))) return true;
    }
  }
  return false;
}

function mergeOffline(parts) {
  const merged = { pwa: false, serviceWorker: false, manifests: [], serviceWorkers: [] };
  for (const part of parts) {
    const item = part.stack.offline || {};
    if (item.pwa) merged.pwa = true;
    if (item.serviceWorker) merged.serviceWorker = true;
    for (const rel of item.manifests || []) merged.manifests.push(part.folder ? part.folder + '/' + rel : rel);
    for (const rel of item.serviceWorkers || []) merged.serviceWorkers.push(part.folder ? part.folder + '/' + rel : rel);
  }
  merged.manifests = unique(merged.manifests).slice(0, 20);
  merged.serviceWorkers = unique(merged.serviceWorkers).slice(0, 20);
  return merged;
}

function classifyAppType(frontend, backend, features, parts) {
  if (features.electron.present) return 'electron';
  if (features.offline.pwa && (backend.framework === 'unknown' || ['html', 'unknown'].includes(frontend.framework))) {
    return 'offline-pwa';
  }
  if (frontend.framework === 'unknown' && backend.framework !== 'unknown' && !hasTemplateUi(parts)) return 'api';
  if (frontend.framework === 'unknown' && backend.framework === 'unknown' && features.cli.present) return 'cli';
  return 'web';
}

function detectStack(repoPath) {
  const parts = projectRoots(repoPath).map((root) => ({
    root,
    folder: folderOf(repoPath, root),
    stack: stackDetector.detect(root),
    db: dbDetector.detect(root),
    auth: authDetector.detect(root),
    env: envReader.readEnv(root),
  }));

  const first = parts[0];
  const frontendPart = parts.find((p) => p.stack.frontend.framework !== 'unknown') || first;
  const backendPart = parts.find((p) => p.stack.backend.framework !== 'unknown') || first;
  const dbPart = parts.find((p) => p.db.dialect !== 'unknown') || first;
  const authPart = parts.find((p) => p.auth.mechanism !== 'none-found') || first;
  const managerPart = parts.find((p) => p.stack.packageManager) || first;
  const electronPart = parts.find((p) => p.stack.electron && p.stack.electron.present);

  const frontend = frontendPart.stack.frontend;
  const backend = backendPart.stack.backend;
  const electron = electronPart
    ? Object.assign({}, electronPart.stack.electron, { folder: electronPart.folder })
    : { present: false, main: null, preloads: [], rendererOnly: false };
  const offline = mergeOffline(parts);
  const cli = {
    present: parts.some((p) => p.stack.cli && p.stack.cli.present),
    packages: parts.filter((p) => p.stack.cli && p.stack.cli.present).map((p) => p.folder || '.'),
  };
  const appType = classifyAppType(frontend, backend, { electron, offline, cli }, parts);
  const capabilities = {
    appType,
    httpRequired: appType === 'web' || appType === 'api',
    browser: frontend.framework !== 'unknown' || hasTemplateUi(parts),
    frontend: frontend.framework !== 'unknown',
    backend: backend.framework !== 'unknown',
    electron: electron.present,
    offline: offline.pwa || offline.serviceWorker,
    pwa: offline.pwa,
    serviceWorker: offline.serviceWorker,
    cli: cli.present,
    monorepo: parts.length > 1,
    projectFolders: parts.map((p) => p.folder || '.'),
  };

  const surfaceParts = unique([frontendPart, backendPart, ...parts.filter((p) => electronPart && p === electronPart)]);
  const endpoints = [];
  const seenEndpoints = new Set();
  let openapi = false;
  for (const part of surfaceParts) {
    const found = surfaceDiscovery.discover(part.root, part.stack.frontend.framework, part.stack.backend.framework);
    for (const endpoint of found.endpoints) {
      const file = withFolder(part.folder, [endpoint.file])[0];
      const key = (endpoint.method || 'UNKNOWN') + '|' + (endpoint.path || '') + '|' + file;
      if (seenEndpoints.has(key)) continue;
      seenEndpoints.add(key);
      endpoints.push(Object.assign({}, endpoint, { file }));
      if (endpoints.length >= MAX_ENDPOINTS) break;
    }
    if (found.openapi) openapi = true;
    if (endpoints.length >= MAX_ENDPOINTS) break;
  }

  const keysPresent = unique([].concat(...parts.map((p) => p.env.keysPresent)));
  const publicPrefixKeys = unique([].concat(...parts.map((p) => p.env.publicPrefixKeys)));

  return {
    appType,
    capabilities,
    frontend,
    backend,
    electron,
    offline,
    cli,
    database: {
      dialect: dbPart.db.dialect,
      layer: dbPart.db.layer,
      files: withFolder(dbPart.folder, dbPart.db.files),
    },
    auth: { mechanism: authPart.auth.mechanism, library: authPart.auth.library, hashing: authPart.auth.hashing },
    env: { keysPresent, publicPrefixKeys },
    surface: { endpoints, openapi },
    packageManager: managerPart.stack.packageManager,
    projectFolders: parts.map((p) => p.folder || '.'),
    confidence: {
      frontend: confidenceFor(frontend.framework, frontend.framework !== 'unknown'),
      backend: confidenceFor(backend.framework, backend.framework !== 'unknown'),
      database: confidenceFor(dbPart.db.dialect, dbPart.db.layer !== 'unknown'),
      auth: confidenceFor(authPart.auth.mechanism, !!authPart.auth.library),
    },
    detectedAt: Date.now(),
  };
}

module.exports = { detectStack, projectRoots };
