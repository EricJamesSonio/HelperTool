'use strict';

const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const ROOT = path.join(__dirname, '..', '..', '..');
const FOLDER = 'security-crawler';
const EXE_NAME = process.platform === 'win32' ? 'security-crawler.exe' : 'security-crawler';
const READY_TIMEOUT_MS = 20000;
const RUN_TIMEOUT_MS = 150000;

function fail(code, message, startup) {
  const err = new Error(message);
  err.code = code;
  err.startup = !!startup;
  return err;
}

function unpacked(p) {
  return String(p).replace(/app\.asar(?=[\\/]|$)/, 'app.asar.unpacked');
}

function candidates() {
  const list = [];
  if (process.resourcesPath) {
    list.push({ kind: 'bundled', cmd: path.join(process.resourcesPath, FOLDER, EXE_NAME), args: [] });
  }
  list.push({ kind: 'bundled', cmd: path.join(ROOT, FOLDER, 'dist', FOLDER, EXE_NAME), args: [] });
  const script = unpacked(path.join(ROOT, FOLDER, 'engine', 'main.py'));
  const custom = process.env.SECURITY_CRAWLER_PYTHON;
  if (custom) list.push({ kind: 'python', cmd: custom, args: [script], script });
  if (process.platform === 'win32') list.push({ kind: 'python', cmd: 'py', args: ['-3', script], script });
  list.push({ kind: 'python', cmd: 'python', args: [script], script });
  list.push({ kind: 'python', cmd: 'python3', args: [script], script });
  return list;
}

function engineEnv() {
  return Object.assign({}, process.env, {
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
    PYTHONUNBUFFERED: '1',
  });
}

function killProc(proc) {
  if (!proc) return;
  try {
    proc.stdin.end();
  } catch (e) {
    /* already closed */
  }
  try {
    proc.kill();
  } catch (e) {
    /* already gone */
  }
}

function execute(candidate, operation, payload, opts) {
  return new Promise((resolve, reject) => {
    let proc;
    try {
      proc = spawn(candidate.cmd, candidate.args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        shell: false,
        cwd: path.dirname(candidate.script || candidate.cmd),
        env: engineEnv(),
      });
    } catch (e) {
      reject(fail('SPAWN_FAILED', e.message, true));
      return;
    }

    const requestId = crypto.randomUUID();
    const rl = readline.createInterface({ input: proc.stdout, terminal: false });
    let settled = false;
    let ready = false;
    let timer = null;
    let stderrTail = '';

    const done = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        rl.close();
      } catch (e) {
        /* already closed */
      }
      killProc(proc);
      if (err) reject(err);
      else resolve(value);
    };

    timer = setTimeout(() => done(fail('START_TIMEOUT', 'The security crawler did not start in time.', true)), READY_TIMEOUT_MS);

    proc.stdin.on('error', () => {});
    proc.stderr.on('data', (chunk) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-1500);
    });
    proc.on('error', (e) => {
      done(fail(e && e.code === 'ENOENT' ? 'NOT_FOUND' : 'SPAWN_FAILED', e ? e.message : 'Spawn failed', !ready));
    });
    proc.on('exit', (code) => {
      setTimeout(() => {
        done(fail('EXITED', 'The security crawler stopped (code ' + code + '). ' + stderrTail.trim(), !ready));
      }, 50);
    });

    rl.on('line', (line) => {
      let msg = null;
      try {
        msg = JSON.parse(String(line).trim());
      } catch (e) {
        return;
      }
      if (!msg) return;
      if (!ready) {
        if (msg.type !== 'ready') return;
        if (msg.ok === false) {
          done(fail(msg.code || 'ENGINE_ERROR', msg.message || 'The crawler could not start.', true));
          return;
        }
        ready = true;
        clearTimeout(timer);
        timer = setTimeout(() => done(fail('TIMEOUT', 'The crawl took too long and was stopped.', false)), (opts && opts.timeoutMs) || RUN_TIMEOUT_MS);
        proc.stdin.write(JSON.stringify({ type: 'request', requestId, operation, payload }) + '\n');
        return;
      }
      if (msg.requestId !== requestId) return;
      if (msg.type === 'progress') {
        if (opts && typeof opts.onProgress === 'function') {
          try {
            opts.onProgress({ stage: msg.stage, percent: msg.percent, message: msg.message });
          } catch (e) {
            /* progress is only a display aid */
          }
        }
        return;
      }
      if (msg.type === 'result') done(null, msg.payload);
      else if (msg.type === 'error') done(fail(msg.code || 'ENGINE_ERROR', msg.message || 'The crawler reported an error.', false));
    });
  });
}

function pickError(errors, sawPython) {
  const loadError = errors.find((e) => e.code === 'ENGINE_LOAD_ERROR');
  if (loadError) return fail('ENGINE_LOAD_ERROR', loadError.message, false);
  const exited = errors.find((e) => e.code === 'EXITED');
  if (exited) return fail('ENGINE_START_FAILED', 'The security crawler crashed on startup. ' + exited.message.slice(-400), false);
  let message = 'The security crawler is not available.';
  if (sawPython) {
    message += ' Install Python 3.9 or newer, or run "node scripts/build-security-crawler.mjs" to build the bundled crawler.';
  } else {
    message += ' The bundled security-crawler build was not found in this installation.';
  }
  return fail('ENGINE_NOT_FOUND', message, false);
}

async function run(operation, payload, opts) {
  const errors = [];
  let sawPython = false;
  for (const candidate of candidates()) {
    if (candidate.kind === 'bundled' && !fs.existsSync(candidate.cmd)) continue;
    if (candidate.kind === 'python') {
      if (!fs.existsSync(candidate.script)) {
        errors.push(fail('SCRIPT_MISSING', 'The crawler files were not found at ' + candidate.script, true));
        continue;
      }
      sawPython = true;
    }
    try {
      const result = await execute(candidate, operation, payload, opts || {});
      return { launcher: candidate.kind, result };
    } catch (e) {
      if (!e.startup) throw e;
      errors.push(e);
    }
  }
  throw pickError(errors, sawPython);
}

module.exports = { run };