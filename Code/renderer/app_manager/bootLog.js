const WINDOW_MS = 30000;
const BLOCK_MS = 100;

async function start() {
  let appStart = performance.timeOrigin;
  try {
    appStart = await window.electronAPI.getAppStartTime();
  } catch (_) {}

  const stamp = (perfMs) => 'T+' + ((performance.timeOrigin + perfMs - appStart) / 1000).toFixed(2) + 's';
  const log = (text, perfMs = performance.now()) => console.warn('[BootUI] ' + stamp(perfMs) + ' ' + text);

  let blockedTotal = 0;
  let blockedCount = 0;

  const tasks = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.duration < BLOCK_MS) continue;
      blockedTotal += entry.duration;
      blockedCount += 1;
      log('UI BLOCKED ' + Math.round(entry.duration) + 'ms', entry.startTime);
    }
  });
  tasks.observe({ type: 'longtask', buffered: true });

  const marks = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.name.startsWith('init:')) log('reached ' + entry.name, entry.startTime);
    }
  });
  marks.observe({ type: 'mark', buffered: true });

  setTimeout(() => {
    tasks.disconnect();
    marks.disconnect();
    log('SUMMARY UI blocked ' + blockedCount + ' times, ' + Math.round(blockedTotal) + 'ms total');
  }, WINDOW_MS);
}

start();