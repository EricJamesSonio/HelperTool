import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const engineDir = path.join(root, 'security-crawler', 'engine');
const distDir = path.join(root, 'security-crawler', 'dist');
const workDir = path.join(root, 'security-crawler', 'build');
const exeName = process.platform === 'win32' ? 'security-crawler.exe' : 'security-crawler';

const options = process.platform === 'win32'
  ? [['py', ['-3']], ['python', []]]
  : [['python3', []], ['python', []]];

function findPython() {
  for (const [cmd, pre] of options) {
    const res = spawnSync(cmd, [...pre, '--version'], { encoding: 'utf8' });
    if (res.status === 0) return { cmd, pre };
  }
  return null;
}

function run(cmd, args) {
  console.log('> ' + cmd + ' ' + args.join(' '));
  const res = spawnSync(cmd, args, { stdio: 'inherit', cwd: root });
  if (res.status !== 0) {
    console.error('Command failed with code ' + res.status);
    process.exit(res.status || 1);
  }
}

const python = findPython();
if (!python) {
  console.error('Python 3 was not found. Install Python 3.9 or newer once to build the security crawler.');
  process.exit(1);
}

const check = spawnSync(python.cmd, [...python.pre, '-m', 'PyInstaller', '--version'], { encoding: 'utf8' });
if (check.status !== 0) {
  run(python.cmd, [...python.pre, '-m', 'pip', 'install', 'pyinstaller']);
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
  console.error('Build finished but ' + built + ' was not found.');
  process.exit(1);
}
console.log('Security crawler built: ' + built);