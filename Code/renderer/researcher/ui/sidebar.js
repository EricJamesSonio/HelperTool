const KEY = 'rs_sidebar';
const prefs = { width: 400, hidden: false, minutes: 5 };

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch (_) {}
}

function apply() {
  const panel = document.getElementById('rsLeftPanel');
  panel.style.flex = '0 0 ' + prefs.width + 'px';
  panel.classList.toggle('rs-hidden', prefs.hidden);
  document.querySelector('.rs-resizer')?.classList.toggle('rs-hidden', prefs.hidden);
}

export function toggleSidebar() {
  prefs.hidden = !prefs.hidden;
  apply();
  save();
}

function addResizer(panel) {
  const handle = document.createElement('div');
  handle.className = 'rs-resizer';
  panel.after(handle);
  handle.addEventListener('pointerdown', (e) => {
    handle.setPointerCapture(e.pointerId);
    window.electronAPI.researcher.hideBrowserView();
    const move = (ev) => {
      const width = ev.clientX - panel.getBoundingClientRect().left;
      prefs.width = Math.round(Math.max(260, Math.min(window.innerWidth * 0.6, width)));
      apply();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('lostpointercapture', () => {
      handle.removeEventListener('pointermove', move);
      save();
      window.electronAPI.researcher.showBrowserView();
    }, { once: true });
  });
}

export function mountSidebar(send) {
  const panel = document.getElementById('rsLeftPanel');
  if (!panel) return;
  try {
    Object.assign(prefs, JSON.parse(localStorage.getItem(KEY)));
  } catch (_) {}

  addResizer(panel);
  apply();
  send({ action: 'idle', minutes: prefs.minutes });
}