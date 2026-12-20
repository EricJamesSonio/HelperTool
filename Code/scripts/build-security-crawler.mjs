import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const engineDir = path.join(root, 'security-crawler', 'engine');
const distDir = path.join(root, 'security-crawler', 'dist');
const workDir = path.join(root, 'security-crawler', 'build');
const exeName = process.platform === 'win32' ? 'security-crawler.exe' : 'security-crawler';
const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const allowInstall = args.includes('--install') || process.env.SECURITY_CRAWLER_ALLOW_INSTALL === '1';
const skipSmoke = args.includes('--no-smoke');

const options = process.platform === 'win32'
  ? [['py', ['-3']], ['python', []]]
  : [['python3', []], ['python', []]];

function fail(message) {
  console.error(message);
  process.exit(1);
}

function findPython() {
  for (const [cmd, pre] of options) {
    const res = spawnSync(cmd, [...pre, '--version'], { encoding: 'utf8', windowsHide: true });
    if (res.status === 0) return { cmd, pre };
  }
  return null;
}

function run(cmd, argsList) {
  console.log('> ' + cmd + ' ' + argsList.join(' '));
  const res = spawnSync(cmd, argsList, { stdio: 'inherit', cwd: root, windowsHide: true });
  if (res.status !== 0) {
    console.error('Command failed with code ' + res.status);
    process.exit(res.status || 1);
  }
}

function pyinstallerAvailable(python) {
  const check = spawnSync(python.cmd, [...python.pre, '-m', 'PyInstaller', '--version'], { encoding: 'utf8', windowsHide: true });
  return check.status === 0;
}

function smokePing(exe) {
  const input = JSON.stringify({ type: 'request', requestId: 'build-smoke', operation: 'ping', payload: {} }) + '\n';
  const res = spawnSync(exe, [], { input, encoding: 'utf8', timeout: 45000, windowsHide: true });
  if (res.error) fail('The built crawler could not be started: ' + res.error.message);
  const out = String(res.stdout || '');
  if (res.status !== 0 || !/"type"\s*:\s*"ready"/.test(out) || !/"ok"\s*:\s*true/.test(out) || !/"pong"\s*:\s*true/.test(out)) {
    fail('The built crawler failed its startup/ping smoke test.\nstdout: ' + out.slice(0, 800) + '\nstderr: ' + String(res.stderr || '').slice(0, 800));
  }
  console.log('Crawler smoke test passed (ready + ping).');
}

for (const required of ['main.py', 'crawler.py', 'probes.py', 'patterns.py', 'http_client.py']) {
  if (!fs.existsSync(path.join(engineDir, required))) fail('Crawler source file is missing: ' + path.join(engineDir, required));
}

const python = findPython();
if (!python) {
  fail('Python 3.9 or newer was not found. Install Python 3 once on the build machine, then run "npm run build:security-crawler".');
}
console.log('Python found: ' + python.cmd + ' ' + python.pre.join(' '));

let hasPyInstaller = pyinstallerAvailable(python);
if (!hasPyInstaller && allowInstall) {
  run(python.cmd, [...python.pre, '-m', 'pip', 'install', 'pyinstaller']);
  hasPyInstaller = pyinstallerAvailable(python);
}
if (!hasPyInstaller) {
  fail(
    'PyInstaller is required to build the bundled security crawler, but it is not installed for ' +
      python.cmd +
      '.\nInstall it once with: ' +
      python.cmd +
      ' ' +
      [...python.pre, '-m', 'pip', 'install', 'pyinstaller'].join(' ') +
      '\nOr run "npm run build:security-crawler:install" (requires internet on the build machine).'
  );
}

if (checkOnly) {
  console.log('Security crawler build preflight passed (Python + PyInstaller).');
  process.exit(0);
}

fs.rmSync(path.join(distDir, 'security-crawler'), { recursive: true, force: true });

run(python.cmd, [
  ...python.pre,
  '-m', 'PyInstaller',
  '--noconfirm',
  '--clean',
  '--onedir',
  '--name', 'security-crawler',
  '--distpath', distDir,
  '--workpath', workDir,
  '--specpath', workDir,
  '--paths', engineDir,
  '--hidden-import', 'crawler',
  '--hidden-import', 'probes',
  '--hidden-import', 'patterns',
  '--hidden-import', 'http_client',
  path.join(engineDir, 'main.py'),
]);

const built = path.join(distDir, 'security-crawler', exeName);
if (!fs.existsSync(built)) {
  fail('Build finished but ' + built + ' was not found.');
}
if (!skipSmoke) smokePing(built);
console.log('Security crawler built: ' + built);
