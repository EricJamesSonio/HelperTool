'use strict';

const { app, ipcMain } = require('electron');

const WINDOW_MS = 30000;
const TICK_MS = 100;
const BLOCK_MS = 150;
const SLOW_MS = 50;

let _installed = false;

function install(startTime) {
  if (_installed) return;
  _installed = true;

  const at = () => Date.now() - startTime;
  const stamp = (ms) => 'T+' + (ms / 1000).toFixed(2) + 's';
  const log = (text) => console.warn('[Boot] ' + stamp(at()) + ' ' + text);

  const running = new Set();
  const calls = [];
  let finished = [];
  let active = true;
  let blockedTotal = 0;
  let blockedCount = 0;

  const orig = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = function (channel, handler) {
    return orig(channel, async function (event, ...args) {
      if (!active) return handler.call(this, event, ...args);
      const call = { channel, start: at(), ms: 0 };
      running.add(call);
      try {
        return await handler.call(this, event, ...args);
      } finally {
        call.ms = at() - call.start;
        running.delete(call);
        finished.push(call);
        calls.push(call);
        if (call.ms >= SLOW_MS) log('IPC ' + channel + ' took ' + call.ms + 'ms (started ' + stamp(call.start) + ')');
      }
    });
  };

  let last = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    const lag = now - last - TICK_MS;
    last = now;
    if (lag >= BLOCK_MS) {
      blockedTotal += lag;
      blockedCount += 1;
      const names = [...running, ...finished].map((c) => c.channel);
      log('MAIN BLOCKED ' + lag + 'ms, active: ' + ([...new Set(names)].join(', ') || 'no IPC (startup code)'));
    }
    finished = [];
  }, TICK_MS);

  app.on('web-contents-created', (_event, contents) => {
    contents.on('did-finish-load', () => {
      if (active && contents.getType() === 'window') log('window finished loading');
    });
    contents.on('console-message', (e, _level, message) => {
      const text = typeof message === 'string' ? message : String((e && e.message) || '');
      if (text.startsWith('[BootUI]')) console.warn(text);
    });
  });

  app.whenReady().then(() => log('app ready'));

  setTimeout(() => {
    active = false;
    clearInterval(timer);
    log('SUMMARY main blocked ' + blockedCount + ' times, ' + blockedTotal + 'ms total');
    calls.sort((a, b) => b.ms - a.ms).slice(0, 10).forEach((c, i) => {
      log('SUMMARY slow #' + (i + 1) + ' ' + c.channel + ' ' + c.ms + 'ms at ' + stamp(c.start));
    });
    for (const c of running) log('SUMMARY still running: ' + c.channel + ' since ' + stamp(c.start));
  }, WINDOW_MS);
}

module.exports = { install };