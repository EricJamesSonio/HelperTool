'use strict';

const fs = require('fs');
const path = require('path');

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.svelte-kit', 'vendor',
  '.venv', 'venv', '__pycache__', 'target', 'bin', 'obj', '.idea', '.vscode', 'tests', 'test', 'fixtures', 'docs',
]);
const MAX_FILES = 900;
const MAX_DEPTH = 6;
const MAX_TEXT_BYTES = 256 * 1024;

const JS_EXT_RE = /\.(?:[cm]?js|jsx|tsx?)$/i;
const PHP_EXT_RE = /\.php$/i;
const PY_EXT_RE = /\.py$/i;
const GO_EXT_RE = /\.go$/i;
const JAVA_EXT_RE = /\.(?:java|kt|kts)$/i;
const CS_EXT_RE = /\.cs$/i;
const RB_EXT_RE = /\.rb$/i;

function readText(file) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > MAX_TEXT_BYTES) return '';
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    return '';
  }
}

function normalizeRoute(value) {
  let text = String(value || '').trim();
  if (!text) return '/';
  if (!text.startsWith('/')) text = '/' + text;
  text = text.replace(/\/+/g, '/');
  if (text.length > 1 && text.endsWith('/')) text = text.slice(0, -1);
  return text.slice(0, 200);
}

function joinRoute(prefix, route) {
  const left = String(prefix || '').trim();
  const right = String(route || '').trim();
  if (!left) return normalizeRoute(right || '/');
  if (!right || right === '/') return normalizeRoute(left);
  return normalizeRoute(left.replace(/\/+$/, '') + '/' + right.replace(/^\/+/, ''));
}

function collectFiles(root, accept, out, depthLeft) {
  if (depthLeft < 0 || out.length >= MAX_FILES) return;
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch (e) {
    return;
  }
  for (const entry of entries) {
    if (out.length >= MAX_FILES) return;
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, accept, out, depthLeft - 1);
    } else if (entry.isFile() && accept(entry.name)) {
      out.push(full);
    }
  }
}

function relOf(repoPath, file) {
  return path.relative(repoPath, file).split(path.sep).join('/');
}

function discoverNext(repoPath, add) {
  const candidates = [
    { dir: path.join(repoPath, 'app', 'api'), prefix: '/api' },
    { dir: path.join(repoPath, 'pages', 'api'), prefix: '/api' },
    { dir: path.join(repoPath, 'src', 'app', 'api'), prefix: '/api' },
    { dir: path.join(repoPath, 'src', 'pages', 'api'), prefix: '/api' },
  ];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate.dir)) continue;
    const files = [];
    collectFiles(candidate.dir, (name) => JS_EXT_RE.test(name), files, 8);
    for (const file of files) {
      const rel = path.relative(candidate.dir, file).split(path.sep).join('/');
      let route = rel.replace(/\.[^.]+$/, '');
      route = route.replace(/\/route$/, '').replace(/\/index$/, '');
      const url = joinRoute(candidate.prefix, route);
      const text = readText(file);
      const methods = new Set();
      const methodRe = /\bexport\s+(?:async\s+)?(?:function|const|let)\s+(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)\b/g;
      let match = methodRe.exec(text);
      while (match) {
        methods.add(match[1]);
        match = methodRe.exec(text);
      }
      if (!methods.size) methods.add('UNKNOWN');
      for (const method of methods) add(method, url, relOf(repoPath, file));
    }
  }
}

function discoverJs(repoPath, files, add) {
  const routeRe = /\b(?:app|router|server|fastify|instance|koa|route)\.(get|post|put|patch|delete|options|head|all)\s*\(\s*['"`]([^'"`]+)['"`]/g;
  const mountRe = /\b(?:app|router|server|fastify|instance|koa)\.(?:route|use)\s*\(\s*['"`]([^'"`]+)['"`]/g;
  const nestRouteRe = /@(Get|Post|Put|Patch|Delete|Options|Head|All)\s*\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/g;
  for (const file of files) {
    if (!JS_EXT_RE.test(file)) continue;
    const text = readText(file);
    if (!text) continue;
    const rel = relOf(repoPath, file);
    const controller = /@Controller\s*\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/.exec(text);
    const prefix = controller && controller[1] ? controller[1] : '';
    let match = routeRe.exec(text);
    while (match) {
      const method = match[1].toUpperCase();
      add(method === 'ALL' ? 'ANY' : method, normalizeRoute(match[2]), rel);
      match = routeRe.exec(text);
    }
    match = mountRe.exec(text);
    while (match) {
      add('UNKNOWN', normalizeRoute(match[1]), rel);
      match = mountRe.exec(text);
    }
    match = nestRouteRe.exec(text);
    while (match) {
      const method = match[1].toUpperCase();
      add(method === 'ALL' ? 'ANY' : method, joinRoute(prefix, match[2] || ''), rel);
      match = nestRouteRe.exec(text);
    }
    routeRe.lastIndex = 0;
    mountRe.lastIndex = 0;
    nestRouteRe.lastIndex = 0;
  }
}

function discoverPhp(repoPath, files, add) {
  const routeRe = /Route::(get|post|put|patch|delete|options|any|match)\s*\(\s*['"]([^'"]+)['"]/g;
  const resourceRe = /Route::(?:resource|apiResource)\s*\(\s*['"]([^'"]+)['"]/g;
  for (const file of files) {
    if (!PHP_EXT_RE.test(file)) continue;
    const text = readText(file);
    if (!text || !/Route::/.test(text)) continue;
    const rel = relOf(repoPath, file);
    let match = routeRe.exec(text);
    while (match) {
      const raw = match[1].toLowerCase();
      add(raw === 'any' ? 'ANY' : raw === 'match' ? 'UNKNOWN' : raw.toUpperCase(), normalizeRoute(match[2]), rel);
      match = routeRe.exec(text);
    }
    match = resourceRe.exec(text);
    while (match) {
      const route = normalizeRoute(match[1]);
      for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) add(method, route, rel);
      match = resourceRe.exec(text);
    }
    routeRe.lastIndex = 0;
    resourceRe.lastIndex = 0;
  }
}

function discoverPython(repoPath, files, add) {
  const decoratorRe = /@[\w.]+\.(get|post|put|patch|delete|options|head|route)\s*\(\s*['"]([^'"]+)['"]/g;
  const djangoRe = /\b(?:path|re_path)\s*\(\s*r?['"]([^'"]*)['"]/g;
  for (const file of files) {
    if (!PY_EXT_RE.test(file)) continue;
    const text = readText(file);
    if (!text) continue;
    const rel = relOf(repoPath, file);
    let match = decoratorRe.exec(text);
    while (match) {
      const raw = match[1].toLowerCase();
      add(raw === 'route' ? 'UNKNOWN' : raw.toUpperCase(), normalizeRoute(match[2]), rel);
      match = decoratorRe.exec(text);
    }
    if (/urlpatterns\s*=/.test(text)) {
      match = djangoRe.exec(text);
      while (match) {
        add('UNKNOWN', normalizeRoute(match[1]), rel);
        match = djangoRe.exec(text);
      }
    }
    decoratorRe.lastIndex = 0;
    djangoRe.lastIndex = 0;
  }
}

function discoverGo(repoPath, files, add) {
  const methodRe = /\.\s*(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD|Any)\s*\(\s*"([^"]+)"/g;
  const stdRe = /\b(?:HandleFunc|Handle)\s*\(\s*"([^"]+)"/g;
  for (const file of files) {
    if (!GO_EXT_RE.test(file)) continue;
    const text = readText(file);
    if (!text) continue;
    const rel = relOf(repoPath, file);
    let match = methodRe.exec(text);
    while (match) {
      add(match[1] === 'Any' ? 'ANY' : match[1], normalizeRoute(match[2]), rel);
      match = methodRe.exec(text);
    }
    match = stdRe.exec(text);
    while (match) {
      add('UNKNOWN', normalizeRoute(match[1]), rel);
      match = stdRe.exec(text);
    }
    methodRe.lastIndex = 0;
    stdRe.lastIndex = 0;
  }
}

function discoverJvmAndCs(repoPath, files, add) {
  const mappingRe = /@(Get|Post|Put|Patch|Delete|Request)Mapping\s*\(\s*(?:(?:value|path)\s*=\s*)?["']([^"']+)["']/g;
  const csHttpRe = /\[Http(Get|Post|Put|Patch|Delete)\s*\(\s*"([^"]+)"/g;
  const csRouteRe = /\[Route\s*\(\s*"([^"]+)"/g;
  for (const file of files) {
    const rel = relOf(repoPath, file);
    if (JAVA_EXT_RE.test(file)) {
      const text = readText(file);
      let match = mappingRe.exec(text);
      while (match) {
        const raw = match[1];
        add(raw === 'Request' ? 'UNKNOWN' : raw.toUpperCase(), normalizeRoute(match[2]), rel);
        match = mappingRe.exec(text);
      }
      mappingRe.lastIndex = 0;
    } else if (CS_EXT_RE.test(file)) {
      const text = readText(file);
      let match = csHttpRe.exec(text);
      while (match) {
        add(match[1].toUpperCase(), normalizeRoute(match[2]), rel);
        match = csHttpRe.exec(text);
      }
      match = csRouteRe.exec(text);
      while (match) {
        add('UNKNOWN', normalizeRoute(match[1]), rel);
        match = csRouteRe.exec(text);
      }
      csHttpRe.lastIndex = 0;
      csRouteRe.lastIndex = 0;
    }
  }
}

function discoverRuby(repoPath, files, add) {
  const routeRe = /\b(get|post|put|patch|delete)\s+['"]([^'"]+)['"]/g;
  for (const file of files) {
    if (!RB_EXT_RE.test(file)) continue;
    const text = readText(file);
    if (!text || !/(?:Rails\.application\.routes|Sinatra::Base|routes\.draw)/.test(text)) continue;
    const rel = relOf(repoPath, file);
    let match = routeRe.exec(text);
    while (match) {
      add(match[1].toUpperCase(), normalizeRoute(match[2]), rel);
      match = routeRe.exec(text);
    }
    routeRe.lastIndex = 0;
  }
}

function hasOpenApi(repoPath) {
  const dirs = [repoPath, path.join(repoPath, 'docs'), path.join(repoPath, 'api')];
  const names = ['openapi.json', 'openapi.yaml', 'openapi.yml', 'swagger.json', 'swagger.yaml', 'swagger.yml'];
  for (const dir of dirs) {
    for (const name of names) {
      if (fs.existsSync(path.join(dir, name))) return true;
    }
  }
  return false;
}

function discover(repoPath, frontendFramework, backendFramework) {
  const endpoints = [];
  const seen = new Set();
  const add = (method, route, file) => {
    if (endpoints.length >= MAX_FILES * 2) return;
    const cleanMethod = String(method || 'UNKNOWN').toUpperCase();
    const cleanPath = normalizeRoute(route);
    const key = cleanMethod + '|' + cleanPath + '|' + file;
    if (seen.has(key)) return;
    seen.add(key);
    endpoints.push({ method: cleanMethod, path: cleanPath, file });
  };

  discoverNext(repoPath, add);

  const files = [];
  collectFiles(repoPath, () => true, files, MAX_DEPTH);
  discoverJs(repoPath, files, add);
  discoverPhp(repoPath, files, add);
  discoverPython(repoPath, files, add);
  discoverGo(repoPath, files, add);
  discoverJvmAndCs(repoPath, files, add);
  discoverRuby(repoPath, files, add);

  return {
    endpoints: endpoints.slice(0, 500),
    openapi: hasOpenApi(repoPath),
  };
}

module.exports = { discover };
