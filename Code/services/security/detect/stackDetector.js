'use strict';

const fs = require('fs');
const path = require('path');

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.svelte-kit', 'vendor',
  '.venv', 'venv', '__pycache__', 'target', 'bin', 'obj', '.idea', '.vscode', 'tests', 'test', 'fixtures', 'docs', 'app-profile',
]);
const MAX_SCAN_FILES = 1200;
const MAX_SCAN_DEPTH = 4;
const MAX_TEXT_BYTES = 200 * 1024;

function exists(p) {
  try {
    return fs.existsSync(p);
  } catch (e) {
    return false;
  }
}

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    return null;
  }
}

function readText(p) {
  try {
    const stat = fs.statSync(p);
    if (!stat.isFile() || stat.size > MAX_TEXT_BYTES) return '';
    return fs.readFileSync(p, 'utf8');
  } catch (e) {
    return '';
  }
}

function walkFiles(root, accept, out, depthLeft) {
  if (depthLeft < 0 || out.length >= MAX_SCAN_FILES) return;
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch (e) {
    return;
  }
  for (const entry of entries) {
    if (out.length >= MAX_SCAN_FILES) return;
    if (entry.name.startsWith('.') || SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, accept, out, depthLeft - 1);
    } else if (entry.isFile() && accept(entry.name)) {
      out.push(full);
    }
  }
}

function hasDependency(deps, pattern) {
  for (const name of deps.keys()) {
    if (pattern instanceof RegExp ? pattern.test(name) : name === pattern) return true;
  }
  return false;
}

function allDependencies(pkg) {
  return new Set(
    Object.keys(
      Object.assign({}, pkg && pkg.optionalDependencies, pkg && pkg.peerDependencies, pkg && pkg.dependencies, pkg && pkg.devDependencies)
    )
  );
}

function composerDeps(repoPath) {
  const composer = readJson(path.join(repoPath, 'composer.json'));
  const out = new Set();
  if (!composer) return out;
  for (const key of ['require', 'require-dev']) {
    const list = composer[key];
    if (list && typeof list === 'object') for (const name of Object.keys(list)) out.add(name.toLowerCase());
  }
  return out;
}

function detectFrontend(repoPath, pkg, deps) {
  const has = (name) => deps.has(name);
  const composer = composerDeps(repoPath);
  let framework = 'unknown';
  let bundler = null;

  if (
    has('next') ||
    exists(path.join(repoPath, 'next.config.js')) ||
    exists(path.join(repoPath, 'next.config.mjs')) ||
    exists(path.join(repoPath, 'next.config.ts'))
  ) {
    framework = 'nextjs';
    bundler = 'next';
  } else if (has('nuxt') || has('nuxt3') || exists(path.join(repoPath, 'nuxt.config.js')) || exists(path.join(repoPath, 'nuxt.config.ts'))) {
    framework = 'nuxt';
  } else if (has('@sveltejs/kit') || exists(path.join(repoPath, 'svelte.config.js'))) {
    framework = 'sveltekit';
  } else if (has('svelte')) {
    framework = 'svelte';
  } else if (has('@angular/core') || exists(path.join(repoPath, 'angular.json'))) {
    framework = 'angular';
  } else if (has('vue')) {
    framework = 'vue';
  } else if (has('react') && has('react-dom')) {
    framework = 'react';
  } else if (has('astro') || exists(path.join(repoPath, 'astro.config.mjs'))) {
    framework = 'astro';
  } else if (has('@remix-run/react') || exists(path.join(repoPath, 'remix.config.js'))) {
    framework = 'remix';
  } else if (has('solid-js')) {
    framework = 'solid';
  } else if (has('preact')) {
    framework = 'preact';
  } else if (composer.has('laravel/framework')) {
    framework = 'laravel';
  } else if (exists(path.join(repoPath, 'index.html'))) {
    framework = 'html';
  }

  if (!bundler) {
    if (exists(path.join(repoPath, 'vite.config.js')) || exists(path.join(repoPath, 'vite.config.ts')) || exists(path.join(repoPath, 'vite.config.mjs')) || has('vite')) bundler = 'vite';
    else if (has('react-scripts')) bundler = 'cra';
    else if (has('webpack')) bundler = 'webpack';
    else if (has('parcel')) bundler = 'parcel';
    else if (has('esbuild')) bundler = 'esbuild';
    else if (framework === 'astro') bundler = 'vite';
  }

  const language = framework === 'laravel' ? 'php' : exists(path.join(repoPath, 'tsconfig.json')) || has('typescript') ? 'ts' : 'js';
  const rendering =
    framework === 'nextjs' ||
    framework === 'nuxt' ||
    framework === 'sveltekit' ||
    framework === 'laravel' ||
    framework === 'remix' ||
    framework === 'astro'
      ? 'ssr'
      : framework === 'html'
        ? 'static'
        : 'spa';

  return { framework, language, rendering, bundler };
}

function detectPythonFramework(repoPath) {
  const files = ['requirements.txt', 'requirements-dev.txt', 'pyproject.toml', 'Pipfile', 'setup.py'];
  let text = '';
  for (const name of files) {
    const full = path.join(repoPath, name);
    if (!exists(full)) continue;
    if (name === 'requirements.txt' || name === 'requirements-dev.txt' || name === 'pyproject.toml' || name === 'Pipfile') text += '\n' + readText(full);
  }
  const hasText = text.length > 1;
  if (!hasText && !exists(path.join(repoPath, 'manage.py')) && !exists(path.join(repoPath, 'requirements.txt'))) return null;
  const low = text.toLowerCase();
  if (/\bdjango\b/.test(low) || exists(path.join(repoPath, 'manage.py'))) return 'django';
  if (/\bfastapi\b/.test(low)) return 'fastapi';
  if (/\bflask\b/.test(low)) return 'flask';
  if (/\bstarlette\b/.test(low)) return 'starlette';
  if (/\btornado\b/.test(low)) return 'tornado';
  if (/\bpyramid\b/.test(low)) return 'pyramid';
  if (/\bbottle\b/.test(low)) return 'bottle';
  if (/\baiohttp\b/.test(low)) return 'aiohttp';
  if (hasText) return 'python';
  return null;
}

function detectBackend(repoPath, pkg, deps) {
  const has = (name) => deps.has(name);
  let framework = 'unknown';
  let language = 'unknown';

  if (has('next') || exists(path.join(repoPath, 'next.config.js')) || exists(path.join(repoPath, 'next.config.mjs'))) {
    framework = 'next-api';
    language = deps.has('typescript') || exists(path.join(repoPath, 'tsconfig.json')) ? 'ts' : 'js';
  } else if (has('express')) {
    framework = 'express';
    language = exists(path.join(repoPath, 'tsconfig.json')) ? 'ts' : 'js';
  } else if (has('fastify')) {
    framework = 'fastify';
    language = exists(path.join(repoPath, 'tsconfig.json')) ? 'ts' : 'js';
  } else if (has('koa')) {
    framework = 'koa';
    language = exists(path.join(repoPath, 'tsconfig.json')) ? 'ts' : 'js';
  } else if (has('@nestjs/core')) {
    framework = 'nestjs';
    language = 'ts';
  } else if (has('@hapi/hapi')) {
    framework = 'hapi';
    language = 'js';
  } else if (has('hono')) {
    framework = 'hono';
    language = exists(path.join(repoPath, 'tsconfig.json')) ? 'ts' : 'js';
  } else if (has('@adonisjs/core')) {
    framework = 'adonis';
    language = 'js';
  }

  const composer = composerDeps(repoPath);
  if (framework === 'unknown' && composer.size) {
    language = 'php';
    if (composer.has('laravel/framework')) framework = 'laravel';
    else if (composer.has('symfony/framework-bundle') || composer.has('symfony/http-kernel')) framework = 'symfony';
    else if (composer.has('slim/slim')) framework = 'slim';
    else if (composer.has('codeigniter4/framework')) framework = 'codeigniter';
  }

  if (framework === 'unknown') {
    const python = detectPythonFramework(repoPath);
    if (python) {
      framework = python;
      language = 'python';
    }
  }

  if (framework === 'unknown' && exists(path.join(repoPath, 'go.mod'))) {
    const mod = readText(path.join(repoPath, 'go.mod')).toLowerCase();
    language = 'go';
    if (/github\.com\/gin-gonic\/gin/.test(mod)) framework = 'gin';
    else if (/github\.com\/gofiber\/fiber/.test(mod)) framework = 'fiber';
    else if (/github\.com\/labstack\/echo/.test(mod)) framework = 'echo';
    else if (/github\.com\/go-chi\/chi/.test(mod)) framework = 'chi';
    else if (/github\.com\/gorilla\/mux/.test(mod)) framework = 'gorilla-mux';
    else framework = 'go';
  }

  if (framework === 'unknown') {
    const pom = readText(path.join(repoPath, 'pom.xml'));
    const gradle = readText(path.join(repoPath, 'build.gradle')) + '\n' + readText(path.join(repoPath, 'build.gradle.kts'));
    const javaText = (pom + '\n' + gradle).toLowerCase();
    if (pom || gradle) {
      language = exists(path.join(repoPath, 'build.gradle.kts')) ? 'kotlin' : 'java';
      if (/spring-boot|springframework\.boot/.test(javaText)) framework = 'spring-boot';
      else if (/quarkus/.test(javaText)) framework = 'quarkus';
      else if (/micronaut/.test(javaText)) framework = 'micronaut';
      else if (/ktor/.test(javaText)) {
        framework = 'ktor';
        language = 'kotlin';
      } else if (/jakarta\.ws\.rs|javax\.ws\.rs/.test(javaText)) framework = 'jax-rs';
    }
  }

  if (framework === 'unknown') {
    let csproj = [];
    walkFiles(repoPath, (name) => /\.(?:csproj|fsproj)$/i.test(name), csproj, 3);
    if (csproj.length || exists(path.join(repoPath, 'Program.cs'))) {
      language = csproj.some((f) => /\.fsproj$/i.test(f)) ? 'fsharp' : 'csharp';
      let text = '';
      for (const file of csproj.slice(0, 4)) text += '\n' + readText(file);
      if (/Microsoft\.NET\.Sdk\.Web|Microsoft\.AspNetCore|Microsoft\.NET\.Sdk\.Web/i.test(text)) framework = 'aspnet-core';
      else framework = 'dotnet';
    }
  }

  if (framework === 'unknown' && exists(path.join(repoPath, 'Cargo.toml'))) {
    const cargo = readText(path.join(repoPath, 'Cargo.toml')).toLowerCase();
    language = 'rust';
    if (/\baxum\b/.test(cargo)) framework = 'axum';
    else if (/\bactix-web\b/.test(cargo)) framework = 'actix-web';
    else if (/\brocket\b/.test(cargo)) framework = 'rocket';
    else if (/\bwarp\b/.test(cargo)) framework = 'warp';
    else framework = 'rust';
  }

  if (framework === 'unknown' && exists(path.join(repoPath, 'Gemfile'))) {
    const gemfile = readText(path.join(repoPath, 'Gemfile')).toLowerCase();
    language = 'ruby';
    if (/\brails\b/.test(gemfile)) framework = 'rails';
    else if (/\bsinatra\b/.test(gemfile)) framework = 'sinatra';
    else if (/\bhanami\b/.test(gemfile)) framework = 'hanami';
    else framework = 'ruby';
  }

  if (framework === 'unknown' && exists(path.join(repoPath, 'mix.exs'))) {
    const mix = readText(path.join(repoPath, 'mix.exs')).toLowerCase();
    language = 'elixir';
    framework = /\bphoenix\b/.test(mix) ? 'phoenix' : 'elixir';
  }

  if (framework === 'unknown' && pkg) {
    language = exists(path.join(repoPath, 'tsconfig.json')) || deps.has('typescript') ? 'ts' : 'js';
  }

  return { framework, language };
}

function packageManager(repoPath) {
  if (exists(path.join(repoPath, 'pnpm-lock.yaml'))) return 'pnpm';
  if (exists(path.join(repoPath, 'yarn.lock'))) return 'yarn';
  if (exists(path.join(repoPath, 'package-lock.json'))) return 'npm';
  if (exists(path.join(repoPath, 'bun.lock')) || exists(path.join(repoPath, 'bun.lockb'))) return 'bun';
  if (exists(path.join(repoPath, 'composer.lock'))) return 'composer';
  if (exists(path.join(repoPath, 'poetry.lock'))) return 'poetry';
  if (exists(path.join(repoPath, 'Pipfile.lock'))) return 'pipenv';
  if (exists(path.join(repoPath, 'requirements.txt'))) return 'pip';
  if (exists(path.join(repoPath, 'go.mod'))) return 'go';
  if (exists(path.join(repoPath, 'Cargo.lock'))) return 'cargo';
  return null;
}

function detectElectron(repoPath, pkg, deps) {
  const present = deps.has('electron') || exists(path.join(repoPath, 'electron-builder.yml')) || exists(path.join(repoPath, 'electron-builder.json'));
  if (!present) return { present: false, main: null, preloads: [], rendererOnly: false };
  const mainCandidates = [];
  if (pkg && typeof pkg.main === 'string' && pkg.main.trim()) mainCandidates.push(pkg.main.trim());
  for (const name of ['main.js', 'main.cjs', 'main.mjs', 'main.ts', 'electron/main.js', 'electron/main.ts', 'src/main.js', 'src/main.ts', 'src/main/index.js', 'src/main/index.ts']) {
    if (exists(path.join(repoPath, name))) mainCandidates.push(name);
  }
  const preloadFiles = [];
  walkFiles(repoPath, (name) => /^preload(?:\.[\w-]+)?\.(?:[cm]?[jt]s)$/i.test(name), preloadFiles, 3);
  const preloads = preloadFiles.map((f) => path.relative(repoPath, f).split(path.sep).join('/'));
  return {
    present: true,
    main: mainCandidates.length ? mainCandidates[0] : null,
    preloads: preloads.slice(0, 20),
    rendererOnly: !mainCandidates.length,
  };
}

function detectOffline(repoPath, deps) {
  const pwaDeps = ['workbox-webpack-plugin', 'workbox-build', 'next-pwa', '@ducanh2912/next-pwa', 'vite-plugin-pwa', '@angular/pwa', '@vite-pwa/assets-generator'];
  const hasPwaDep = pwaDeps.some((name) => deps.has(name));
  const roots = ['', 'public', 'src', 'static'].map((dir) => path.join(repoPath, dir));
  const swNames = ['sw.js', 'sw.ts', 'service-worker.js', 'service-worker.ts', 'serviceWorker.js', 'serviceWorker.ts'];
  const manifestNames = ['manifest.json', 'manifest.webmanifest'];
  const serviceWorkers = [];
  const manifests = [];
  for (const dir of roots) {
    for (const name of swNames) {
      const full = path.join(dir, name);
      if (exists(full)) serviceWorkers.push(path.relative(repoPath, full).split(path.sep).join('/'));
    }
    for (const name of manifestNames) {
      const full = path.join(dir, name);
      if (exists(full)) manifests.push(path.relative(repoPath, full).split(path.sep).join('/'));
    }
  }
  const serviceWorker = serviceWorkers.length > 0 || hasPwaDep;
  return {
    pwa: manifests.length > 0 || hasPwaDep || serviceWorker,
    serviceWorker,
    manifests: manifests.slice(0, 10),
    serviceWorkers: serviceWorkers.slice(0, 10),
  };
}

function detectCli(repoPath, pkg, deps) {
  const bin = !!(pkg && (typeof pkg.bin === 'string' || (pkg.bin && typeof pkg.bin === 'object' && Object.keys(pkg.bin).length)));
  const cliDeps = ['commander', 'yargs', 'cac', 'meow', '@oclif/core', 'clipanion', 'pastel', 'ink'];
  const hasCliDep = cliDeps.some((name) => deps.has(name));
  let pythonScript = false;
  const pyproject = readText(path.join(repoPath, 'pyproject.toml'));
  if (/\[(?:project\.scripts|tool\.poetry\.scripts)\]/i.test(pyproject)) pythonScript = true;
  const setup = readText(path.join(repoPath, 'setup.py'));
  if (/entry_points\s*=/.test(setup) && /console_scripts/.test(setup)) pythonScript = true;
  return { present: bin || hasCliDep || pythonScript, bin, hasCliDep, pythonScript };
}

function detect(repoPath) {
  const pkg = readJson(path.join(repoPath, 'package.json'));
  const deps = allDependencies(pkg);
  return {
    frontend: detectFrontend(repoPath, pkg, deps),
    backend: detectBackend(repoPath, pkg, deps),
    packageManager: packageManager(repoPath),
    hasPackageJson: !!pkg,
    electron: detectElectron(repoPath, pkg, deps),
    offline: detectOffline(repoPath, deps),
    cli: detectCli(repoPath, pkg, deps),
  };
}

module.exports = { detect };
