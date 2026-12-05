'use strict';

const fs = require('fs');
const path = require('path');
const { RESULT_FILE } = require('../consoleEnv');

const WIN = process.platform === 'win32';
const KIND_ORDER = ['lint', 'typecheck', 'test', 'build'];
const IGNORE = new Set(['node_modules', 'vendor', 'dist', 'build', 'target', 'bin', 'obj', 'venv', 'env', '__pycache__', 'storage', 'coverage', 'out', 'deps', '_build']);
const COUNT_SKIP = new Set(['node_modules', 'vendor', 'dist', 'build', 'coverage', 'out', 'target']);
const GROUPS = ['apps', 'packages', 'services', 'libs', 'modules', 'projects'];
const MARKERS = new Set([
  'package.json',
  'composer.json',
  'pyproject.toml',
  'requirements.txt',
  'Pipfile',
  'setup.py',
  'manage.py',
  'go.mod',
  'Cargo.toml',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'Gemfile',
  'pubspec.yaml',
  'mix.exs',
]);
const TEST_FILE_RE = /\.(test|spec|e2e-spec|e2e-test)\.[cm]?[jt]sx?$/;
const DOC_RE = /\.(md|mdx|txt|png|jpe?g|gif|svg|ico|webp|pdf|csv)$/i;
const SKIP_PREFIX = /^(\.github|\.husky|\.vscode|docs)\//;
const TOOL_TTL_MS = 30000;
const MAX_CHILD_SCAN = 12;
const PMS = {
  npm: { run: 'npm run ', exec: 'npx --no-install ' },
  pnpm: { run: 'pnpm run ', exec: 'pnpm exec ' },
  yarn: { run: 'yarn run ', exec: 'yarn ' },
  bun: { run: 'bun run ', exec: 'bunx ' },
};

const toolCache = new Map();

function listDir(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    return [];
  }
}

function fileNamesOf(dir) {
  return listDir(dir).filter((e) => e.isFile()).map((e) => e.name);
}

function has(dir, name) {
  return fs.existsSync(path.join(dir, name));
}

function hasAny(dir, names) {
  return names.some((n) => has(dir, n));
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    return '';
  }
}

function readJson(file) {
  try {
    return JSON.parse(readText(file).replace(/^\uFEFF/, ''));
  } catch (e) {
    return null;
  }
}

function safe(fn, ...args) {
  try {
    return fn(...args);
  } catch (e) {
    return null;
  }
}

function findOnPath(bin) {
  const dirs = String(process.env.PATH || process.env.Path || '')
    .split(path.delimiter)
    .filter(Boolean);
  const exts = WIN
    ? String(process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM')
        .split(';')
        .filter(Boolean)
        .map((e) => e.toLowerCase())
        .concat([''])
    : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      if (fs.existsSync(path.join(dir, bin + ext))) return true;
    }
  }
  return false;
}

function hasTool(bin) {
  const hit = toolCache.get(bin);
  if (hit && Date.now() - hit.at < TOOL_TTL_MS) return hit.found;
  const found = findOnPath(bin);
  toolCache.set(bin, { found, at: Date.now() });
  return found;
}

function missingTool(bin, label) {
  if (hasTool(bin)) return '';
  return (label || bin) + ' was not found on PATH (looked for "' + bin + '"). Install it or add it to PATH to run this check.';
}

function hasMarker(dir) {
  return fileNamesOf(dir).some((n) => MARKERS.has(n) || /^requirements.*\.txt$/.test(n) || /\.(sln|slnx|csproj)$/i.test(n));
}

function countTestFiles(dir) {
  let count = 0;
  let seen = 0;
  const stack = [dir];
  while (stack.length && seen < 20000) {
    const current = stack.pop();
    for (const e of listDir(current)) {
      seen += 1;
      if (e.name.startsWith('.') || COUNT_SKIP.has(e.name)) continue;
      const full = path.join(current, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (TEST_FILE_RE.test(e.name)) count += 1;
    }
  }
  return count;
}

function findProjects(repoPath) {
  const rels = [];
  if (hasMarker(repoPath)) rels.push('.');
  for (const e of listDir(repoPath)) {
    if (!e.isDirectory() || e.name.startsWith('.') || IGNORE.has(e.name)) continue;
    const full = path.join(repoPath, e.name);
    if (GROUPS.includes(e.name)) {
      for (const c of listDir(full)) {
        if (c.isDirectory() && !c.name.startsWith('.') && !IGNORE.has(c.name) && hasMarker(path.join(full, c.name))) {
          rels.push(e.name + '/' + c.name);
        }
      }
    } else if (hasMarker(full)) {
      rels.push(e.name);
    }
  }
  return rels.slice(0, 30);
}

function pmFor(dir, root) {
  for (const base of [dir, root]) {
    if (has(base, 'pnpm-lock.yaml')) return 'pnpm';
    if (has(base, 'yarn.lock')) return 'yarn';
    if (has(base, 'bun.lockb') || has(base, 'bun.lock')) return 'bun';
  }
  return 'npm';
}

function run(pm, script) {
  return PMS[pm].run + script;
}

function exec(pm, bin, args) {
  return PMS[pm].exec + bin + (args ? ' ' + args : '');
}

/* ---------- node and JavaScript frameworks ---------- */

function nodeFramework(deps) {
  if (deps.next) return 'nextjs';
  if (deps.nuxt) return 'nuxt';
  if (deps['@sveltejs/kit']) return 'sveltekit';
  if (deps.astro) return 'astro';
  if (deps['@angular/core']) return 'angular';
  if (deps['@nestjs/core'] || deps['@nestjs/common']) return 'nestjs';
  if (deps.expo) return 'expo';
  if (deps['react-native']) return 'react-native';
  if (deps.electron) return 'electron';
  if (deps.vue) return 'vue';
  if (deps.svelte) return 'svelte';
  if (deps.react) return 'react';
  if (deps.express) return 'express';
  if (deps.vite) return 'vite';
  return deps.typescript ? 'typescript' : 'node';
}

const NODE_LABELS = {
  nextjs: 'Next.js',
  nuxt: 'Nuxt',
  sveltekit: 'SvelteKit',
  astro: 'Astro',
  angular: 'Angular',
  nestjs: 'NestJS',
  expo: 'Expo',
  'react-native': 'React Native',
  electron: 'Electron',
  vue: 'Vue',
  svelte: 'Svelte',
  react: 'React',
  express: 'Express',
  vite: 'Vite',
  typescript: 'TypeScript',
  node: 'Node.js',
};

function nodeChecks(dir, root) {
  const pkg = readJson(path.join(dir, 'package.json'));
  if (!pkg) return null;
  const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  const deps = Object.assign({}, pkg.dependencies, pkg.devDependencies);
  const pm = pmFor(dir, root);
  const framework = nodeFramework(deps);
  const laravel = has(dir, 'artisan');
  const label = NODE_LABELS[framework];
  const stackName = laravel ? 'Laravel assets (' + label + ')' : label;
  const depsSkip = has(dir, 'node_modules') || has(root, 'node_modules') ? '' : 'Dependencies are not installed (node_modules was not found).';
  const skip = depsSkip || missingTool(pm, pm);
  const names = fileNamesOf(dir);
  const checks = [];
  const script = (n) => (typeof scripts[n] === 'string' && scripts[n].trim() ? scripts[n] : '');
  const add = (kind, title, command, extra) => {
    checks.push(Object.assign({ kind, title, command, tool: 'node', stack: stackName, skip }, extra || {}));
  };

  const tsconfig = has(dir, 'tsconfig.json');
  const eslintConfig = names.some((n) => /^(\.eslintrc(\..+)?|eslint\.config\.[cm]?[jt]s)$/.test(n));

  const lintName = ['lint:ci', 'lint:check', 'lint'].find(script);
  if (lintName) {
    const body = script(lintName);
    if (/--fix\b|--write\b/.test(body)) {
      const m = /^\s*eslint\s+(.*)$/.exec(body);
      if (m) add('lint', 'ESLint (read-only)', exec(pm, 'eslint', m[1].replace(/\s*--fix\b/g, '').trim()));
      else if (deps.eslint) add('lint', 'ESLint (read-only)', exec(pm, 'eslint', '.'));
    } else {
      add('lint', 'Lint', run(pm, lintName));
    }
  } else if (framework === 'angular' && (deps['angular-eslint'] || deps['@angular-eslint/builder'])) {
    add('lint', 'Lint (ng lint)', exec(pm, 'ng', 'lint'));
  } else if (deps.eslint && eslintConfig) {
    add('lint', 'ESLint', exec(pm, 'eslint', '.'));
  }

  const typeName = ['typecheck', 'type-check', 'check-types', 'tsc:check'].find(script);
  if (typeName) {
    add('typecheck', 'Type check', run(pm, typeName));
  } else if (framework === 'nuxt' && deps['vue-tsc']) {
    add('typecheck', 'Type check (nuxi typecheck)', exec(pm, 'nuxi', 'typecheck'));
  } else if (framework === 'astro' && deps['@astrojs/check']) {
    add('typecheck', 'Type check (astro check)', exec(pm, 'astro', 'check'));
  } else if (framework === 'sveltekit' && deps['svelte-check']) {
    add('typecheck', 'Type check (svelte-check)', exec(pm, 'svelte-kit', 'sync') + ' && ' + exec(pm, 'svelte-check', '--tsconfig ./tsconfig.json'));
  } else if (framework === 'angular' && has(dir, 'tsconfig.app.json')) {
    add('typecheck', 'Type check (Angular)', exec(pm, 'tsc', '-p tsconfig.app.json --noEmit'));
  } else if (framework === 'nestjs' && deps.typescript && has(dir, 'tsconfig.build.json')) {
    add('typecheck', 'Type check (NestJS)', exec(pm, 'tsc', '-p tsconfig.build.json --noEmit'));
  } else if (deps['vue-tsc'] && tsconfig) {
    add('typecheck', 'Type check (vue-tsc)', exec(pm, 'vue-tsc', '--noEmit'));
  } else if (deps.typescript && tsconfig && framework !== 'angular') {
    add('typecheck', 'Type check (tsc)', exec(pm, 'tsc', '--noEmit'));
  }

  if (deps.vitest || deps.jest) {
    const files = countTestFiles(dir);
    if (files) {
      if (deps.vitest) {
        add('test', 'Tests (vitest)', exec(pm, 'vitest', 'run --reporter=default --reporter=json --outputFile.json=' + RESULT_FILE), { runner: 'vitest', files });
      } else {
        add('test', 'Tests (jest)', exec(pm, 'jest', '--ci --passWithNoTests --json --outputFile=' + RESULT_FILE), { runner: 'jest', files });
      }
    }
  } else if (script('test') && !/no test specified/i.test(script('test'))) {
    const suffix = framework === 'angular' ? ' -- --watch=false --browsers=ChromeHeadless' : '';
    add('test', 'Tests', run(pm, 'test') + suffix);
  }

  const buildName = ['build:ci', 'build'].find(script);
  const heavy = framework === 'nextjs' || framework === 'nuxt';
  if (buildName) {
    add('build', laravel ? 'Assets build (Vite)' : 'Build', run(pm, buildName), { heavy });
  } else if (framework === 'nextjs') {
    add('build', 'Build (next build)', exec(pm, 'next', 'build'), { heavy: true });
  } else if (framework === 'nuxt') {
    add('build', 'Build (nuxi build)', exec(pm, 'nuxi', 'build'), { heavy: true });
  } else if (framework === 'astro') {
    add('build', 'Build (astro build)', exec(pm, 'astro', 'build'));
  } else if (framework === 'angular') {
    add('build', 'Build (ng build)', exec(pm, 'ng', 'build'));
  } else if (framework === 'nestjs' && deps['@nestjs/cli']) {
    add('build', 'Build (nest build)', exec(pm, 'nest', 'build'));
  } else if (framework === 'sveltekit' || (deps.vite && !laravel && framework !== 'electron')) {
    add('build', 'Build (vite build)', exec(pm, 'vite', 'build'));
  }

  return { checks, stacks: laravel ? ['Vite assets'] : [label] };
}

/* ---------- PHP: Laravel, Symfony, plain PHP ---------- */

function phpChecks(dir) {
  const composer = readJson(path.join(dir, 'composer.json'));
  if (!composer) return null;
  const req = Object.assign({}, composer.require, composer['require-dev']);
  const scripts = composer.scripts && typeof composer.scripts === 'object' ? composer.scripts : {};
  const hasArtisan = has(dir, 'artisan');
  const laravel = !!req['laravel/framework'] || hasArtisan;
  const symfony = !laravel && (!!req['symfony/framework-bundle'] || has(dir, 'bin/console'));
  const stack = laravel ? 'Laravel' : symfony ? 'Symfony' : 'PHP';
  const phpMissing = missingTool('php', 'PHP');
  const composerMissing = missingTool('composer', 'Composer');
  const vendorSkip = has(dir, 'vendor') ? '' : 'Dependencies are not installed (vendor was not found). Run composer install.';
  const baseSkip = phpMissing || vendorSkip;
  const checks = [];
  const add = (kind, title, command, skip) => {
    checks.push({ kind, title, command, tool: 'php', stack, skip: skip === undefined ? baseSkip : skip });
  };

  add('lint', 'Composer validate', 'composer validate --no-check-publish --no-interaction', composerMissing);

  if (req['laravel/pint']) {
    add('lint', 'Pint', 'php vendor/bin/pint --test');
  } else if (req['squizlabs/php_codesniffer'] || hasAny(dir, ['phpcs.xml', 'phpcs.xml.dist'])) {
    add('lint', 'PHP_CodeSniffer', 'php vendor/bin/phpcs');
  } else if (req['friendsofphp/php-cs-fixer'] || hasAny(dir, ['.php-cs-fixer.php', '.php-cs-fixer.dist.php'])) {
    add('lint', 'PHP CS Fixer', 'php vendor/bin/php-cs-fixer fix --dry-run --diff');
  } else {
    const name = ['lint', 'cs-check', 'phpcs', 'cs'].find((n) => scripts[n]);
    if (name) add('lint', 'Composer ' + name, 'composer run-script ' + name, composerMissing || vendorSkip);
  }

  if (symfony) {
    add('lint', 'Symfony lint:yaml', 'php bin/console lint:yaml config --parse-tags --no-interaction');
    if (req['symfony/twig-bundle'] || req['twig/twig']) add('lint', 'Symfony lint:twig', 'php bin/console lint:twig templates --no-interaction');
    add('build', 'Symfony lint:container', 'php bin/console lint:container --no-interaction');
    if (req['doctrine/doctrine-bundle'] || req['doctrine/orm']) {
      add('build', 'Doctrine mapping', 'php bin/console doctrine:schema:validate --skip-sync --no-interaction');
    }
  }

  if (has(dir, 'phpstan.neon') || has(dir, 'phpstan.neon.dist') || req['phpstan/phpstan'] || req['larastan/larastan'] || req['nunomaduro/larastan']) {
    add('typecheck', 'PHPStan', 'php vendor/bin/phpstan analyse --no-progress --memory-limit=1G');
  } else if (req['vimeo/psalm'] || has(dir, 'psalm.xml')) {
    add('typecheck', 'Psalm', 'php vendor/bin/psalm --no-progress');
  }

  if (has(dir, 'tests')) {
    if (laravel && hasArtisan) add('test', 'Tests (artisan)', 'php artisan test');
    else if (req['pestphp/pest']) add('test', 'Pest', 'php vendor/bin/pest');
    else if (req['phpunit/phpunit']) add('test', 'PHPUnit', 'php vendor/bin/phpunit');
  }

  if (laravel && hasArtisan) {
    add('build', 'Laravel boot and routes (artisan route:list)', 'php artisan route:list --no-interaction');
  }

  return { checks, stacks: [stack] };
}

/* ---------- Python: Django, FastAPI, Flask ---------- */

function pythonChecks(dir) {
  const names = fileNamesOf(dir);
  const reqFile = (n) => /^requirements.*\.txt$/.test(n);
  const isPython = names.some((n) => ['pyproject.toml', 'Pipfile', 'setup.py', 'setup.cfg', 'manage.py'].includes(n) || reqFile(n));
  if (!isPython) return null;
  const text = names
    .filter((n) => reqFile(n) || n === 'pyproject.toml' || n === 'Pipfile')
    .map((n) => readText(path.join(dir, n)))
    .join('\n')
    .toLowerCase();
  const prefix = has(dir, 'poetry.lock') ? 'poetry run ' : has(dir, 'uv.lock') ? 'uv run ' : '';
  const pyBin = WIN ? 'python' : 'python3';
  const py = prefix + pyBin;
  const toolBin = prefix ? prefix.trim().split(' ')[0] : pyBin;
  const skip = missingTool(toolBin, prefix ? toolBin : 'Python');
  const django = has(dir, 'manage.py');
  const stack = django ? 'Django' : text.includes('fastapi') ? 'FastAPI' : text.includes('flask') ? 'Flask' : 'Python';
  const checks = [];
  const add = (kind, title, command) => checks.push({ kind, title, command, tool: 'python', stack, skip });

  if (text.includes('ruff') || hasAny(dir, ['ruff.toml', '.ruff.toml'])) add('lint', 'Ruff', py + ' -m ruff check .');
  else if (text.includes('flake8')) add('lint', 'Flake8', py + ' -m flake8');

  if (text.includes('mypy')) add('typecheck', 'mypy', py + ' -m mypy .');
  else if (text.includes('pyright')) add('typecheck', 'Pyright', prefix + 'pyright');

  if (text.includes('pytest') || has(dir, 'pytest.ini')) add('test', 'Tests (pytest)', py + ' -m pytest -q');
  else if (django) add('test', 'Tests (Django)', py + ' manage.py test');

  if (django) {
    add('build', 'Django check', py + ' manage.py check');
    add('build', 'Migrations in sync', py + ' manage.py makemigrations --check --dry-run');
  } else {
    add('build', 'Syntax check (compileall)', py + ' -m compileall -q -x "(venv|node_modules|site-packages)" .');
  }

  return { checks, stacks: [stack] };
}

/* ---------- Go, Rust ---------- */

function goChecks(dir) {
  if (!has(dir, 'go.mod')) return null;
  const skip = missingTool('go', 'Go');
  const mk = (kind, title, command) => ({ kind, title, command, tool: 'go', stack: 'Go', skip });
  return {
    stacks: ['Go'],
    checks: [mk('typecheck', 'go vet', 'go vet ./...'), mk('test', 'go test', 'go test ./...'), mk('build', 'go build', 'go build ./...')],
  };
}

function rustChecks(dir) {
  if (!has(dir, 'Cargo.toml')) return null;
  const skip = missingTool('cargo', 'Cargo (Rust)');
  const mk = (kind, title, command) => ({ kind, title, command, tool: 'rust', stack: 'Rust', skip });
  return {
    stacks: ['Rust'],
    checks: [mk('typecheck', 'cargo check', 'cargo check'), mk('test', 'cargo test', 'cargo test')],
  };
}

/* ---------- .NET and ASP.NET Core ---------- */

function csprojFiles(dir) {
  const out = [];
  for (const n of fileNamesOf(dir)) if (/\.csproj$/i.test(n)) out.push(path.join(dir, n));
  const src = path.join(dir, 'src');
  const kids = listDir(src).filter((e) => e.isDirectory()).slice(0, MAX_CHILD_SCAN);
  for (const k of kids) {
    for (const n of fileNamesOf(path.join(src, k.name))) if (/\.csproj$/i.test(n)) out.push(path.join(src, k.name, n));
  }
  for (const k of listDir(dir).filter((e) => e.isDirectory() && !IGNORE.has(e.name) && !e.name.startsWith('.')).slice(0, MAX_CHILD_SCAN)) {
    for (const n of fileNamesOf(path.join(dir, k.name))) if (/\.csproj$/i.test(n)) out.push(path.join(dir, k.name, n));
  }
  return out.slice(0, 20);
}

function dotnetChecks(dir) {
  if (!fileNamesOf(dir).some((n) => /\.(sln|slnx|csproj)$/i.test(n))) return null;
  const web = csprojFiles(dir).some((f) => /Sdk="Microsoft\.NET\.Sdk\.Web"/i.test(readText(f)));
  const stack = web ? 'ASP.NET Core' : '.NET';
  const skip = missingTool('dotnet', '.NET SDK');
  const mk = (kind, title, command) => ({ kind, title, command, tool: 'dotnet', stack, skip });
  return {
    stacks: [stack],
    checks: [
      mk('lint', 'dotnet format (verify)', 'dotnet format --verify-no-changes --no-restore -v q'),
      mk('build', 'dotnet build', 'dotnet build --nologo -v q'),
      mk('test', 'dotnet test', 'dotnet test --nologo -v q'),
    ],
  };
}

/* ---------- Java: Spring Boot, Maven, Gradle ---------- */

function javaChecks(dir) {
  const mk = (stack, skip, kind, title, command) => ({ kind, title, command, tool: 'java', stack, skip });
  if (has(dir, 'pom.xml')) {
    const wrapper = has(dir, 'mvnw');
    const mvn = wrapper ? (WIN ? 'mvnw' : './mvnw') : 'mvn';
    const skip = wrapper ? '' : missingTool('mvn', 'Maven');
    const stack = /spring-boot/i.test(readText(path.join(dir, 'pom.xml'))) ? 'Spring Boot' : 'Maven';
    return {
      stacks: [stack],
      checks: [mk(stack, skip, 'test', 'Tests (Maven)', mvn + ' -B -ntp test'), mk(stack, skip, 'build', 'Package (Maven)', mvn + ' -B -ntp -DskipTests package')],
    };
  }
  if (has(dir, 'build.gradle') || has(dir, 'build.gradle.kts')) {
    const wrapper = has(dir, 'gradlew');
    const gradle = wrapper ? (WIN ? 'gradlew' : './gradlew') : 'gradle';
    const skip = wrapper ? '' : missingTool('gradle', 'Gradle');
    const text = readText(path.join(dir, has(dir, 'build.gradle.kts') ? 'build.gradle.kts' : 'build.gradle'));
    const stack = /spring-boot|springframework\.boot/i.test(text) ? 'Spring Boot' : 'Gradle';
    return {
      stacks: [stack],
      checks: [mk(stack, skip, 'test', 'Tests (Gradle)', gradle + ' test'), mk(stack, skip, 'build', 'Build (Gradle)', gradle + ' build -x test')],
    };
  }
  return null;
}

/* ---------- Ruby: Rails ---------- */

function rubyChecks(dir) {
  if (!has(dir, 'Gemfile')) return null;
  const text = readText(path.join(dir, 'Gemfile')).toLowerCase();
  const rails = text.includes('rails');
  const stack = rails ? 'Rails' : 'Ruby';
  const skip = missingTool('bundle', 'Bundler (Ruby)');
  const checks = [];
  const add = (kind, title, command) => checks.push({ kind, title, command, tool: 'ruby', stack, skip });
  if (text.includes('rubocop')) add('lint', 'RuboCop', 'bundle exec rubocop');
  if (rails && text.includes('brakeman')) add('lint', 'Brakeman', 'bundle exec brakeman -q --no-pager');
  if (text.includes('rspec')) add('test', 'RSpec', 'bundle exec rspec');
  else if (rails) add('test', 'Rails tests', 'bundle exec rails test');
  if (rails && has(dir, 'config/application.rb')) add('build', 'Rails zeitwerk:check', 'bundle exec rails zeitwerk:check');
  return { checks, stacks: [stack] };
}

/* ---------- Dart, Flutter, Elixir ---------- */

function dartChecks(dir) {
  if (!has(dir, 'pubspec.yaml')) return null;
  const flutter = /^\s*flutter\s*:/m.test(readText(path.join(dir, 'pubspec.yaml')));
  const bin = flutter ? 'flutter' : 'dart';
  const stack = flutter ? 'Flutter' : 'Dart';
  const skip = missingTool(bin, stack);
  const checks = [];
  const add = (kind, title, command) => checks.push({ kind, title, command, tool: 'dart', stack, skip });
  add('typecheck', stack + ' analyze', bin + ' analyze');
  if (has(dir, 'test')) add('test', 'Tests (' + bin + ')', bin + ' test');
  return { checks, stacks: [stack] };
}

function elixirChecks(dir) {
  if (!has(dir, 'mix.exs')) return null;
  const toolSkip = missingTool('mix', 'Elixir (mix)');
  const depsSkip = has(dir, 'deps') ? '' : 'Dependencies are not installed (deps was not found). Run mix deps.get.';
  const skip = toolSkip || depsSkip;
  const phoenix = /:phoenix\b/.test(readText(path.join(dir, 'mix.exs')));
  const stack = phoenix ? 'Phoenix' : 'Elixir';
  const checks = [];
  const add = (kind, title, command) => checks.push({ kind, title, command, tool: 'elixir', stack, skip });
  add('lint', 'mix format (check)', 'mix format --check-formatted');
  add('build', 'mix compile', 'mix compile --warnings-as-errors');
  if (has(dir, 'test')) add('test', 'Tests (mix)', 'mix test');
  return { checks, stacks: [stack] };
}

function detectProject(repoPath, rel) {
  const dir = path.resolve(repoPath, rel);
  const parts = [
    safe(nodeChecks, dir, repoPath),
    safe(phpChecks, dir),
    safe(pythonChecks, dir),
    safe(goChecks, dir),
    safe(rustChecks, dir),
    safe(dotnetChecks, dir),
    safe(javaChecks, dir),
    safe(rubyChecks, dir),
    safe(dartChecks, dir),
    safe(elixirChecks, dir),
  ].filter(Boolean);
  const checks = [];
  const stacks = [];
  for (const part of parts) {
    checks.push(...part.checks);
    for (const s of part.stacks) if (!stacks.includes(s)) stacks.push(s);
  }
  if (!checks.length) return null;
  checks.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  return { rel, dir, label: rel === '.' ? 'root' : rel, stacks, checks };
}

function detectProjects(repoPath) {
  return findProjects(repoPath)
    .map((rel) => detectProject(repoPath, rel))
    .filter(Boolean);
}

function assignFiles(projects, files) {
  const picked = new Set();
  const rank = (p) => (p.rel === '.' ? 0 : p.rel.length + 1);
  for (const raw of files) {
    const f = String(raw).replace(/\\/g, '/').replace(/^\.\//, '');
    if (!f || DOC_RE.test(f) || SKIP_PREFIX.test(f)) continue;
    let best = null;
    for (const p of projects) {
      const hit = p.rel === '.' || f === p.rel || f.startsWith(p.rel + '/');
      if (hit && (!best || rank(p) > rank(best))) best = p;
    }
    if (best) picked.add(best.rel);
  }
  return projects.filter((p) => picked.has(p.rel));
}

module.exports = { detectProjects, assignFiles, countTestFiles, missingTool, KIND_ORDER };