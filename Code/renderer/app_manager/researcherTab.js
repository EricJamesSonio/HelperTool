import { closeAllPanels } from './toolsManager.js';

const ICON = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="2"/></svg>';

let tab = null;
let sleepBtn = null;

const loadResearcher = () => import('../researcherUI.js');

function setAwake(snapshot) {
  const awake = !!snapshot?.tabs?.some((t) => !t.sleeping);
  tab.classList.toggle('asleep', !awake);
  sleepBtn.style.display = awake ? '' : 'none';
}

async function openTab() {
  const mod = await loadResearcher();
  if (mod.isResearcherOpen()) return;
  closeAllPanels();
  mod.open();
}

async function leaveTab() {
  if (!document.body.classList.contains('rs-open')) return;
  const mod = await loadResearcher();
  mod.close();
}

async function sleepResearcher() {
  await leaveTab();
  setAwake(await window.electronAPI.researcher.tabs({ action: 'sleepAll' }));
}

function build() {
  const bar = document.getElementById('repoTabsBar');
  if (!bar) return;

  tab = document.createElement('div');
  tab.className = 'rt-tab rs-toptab';
  tab.title = 'Researcher';
  tab.innerHTML = ICON + '<span class="rt-name">Researcher</span>';

  sleepBtn = document.createElement('button');
  sleepBtn.type = 'button';
  sleepBtn.className = 'rt-btn';
  sleepBtn.title = 'Put Researcher to sleep';
  sleepBtn.textContent = '\u263E';
  tab.append(sleepBtn);
  bar.prepend(tab);
  setAwake(null);

  bar.addEventListener('click', (e) => {
    if (!tab.contains(e.target)) leaveTab();
    else if (e.target === sleepBtn) sleepResearcher();
    else openTab();
  }, true);

  document.addEventListener('researcher:visibility', (e) => {
    document.body.classList.toggle('rs-open', e.detail.open);
    tab.classList.toggle('master', e.detail.open);
  });
  document.addEventListener('researcher:tabs', (e) => setAwake(e.detail));

  window.electronAPI.featuresGet()
    .then((feats) => {
      if (feats?.researcherTool === false) tab.style.display = 'none';
    })
    .catch(() => {});
}

build();