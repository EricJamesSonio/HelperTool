/**
 * panelFactory.js
 * Single responsibility: creates slide-over panel DOM elements.
 * Each createXxxPanel() returns the panel element and appends it to body.
 */

const ICON_CLOSE = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 5l10 10"/><path d="M15 5L5 15"/></svg>';
const ICON_BACK = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 10H5"/><path d="m10 5-5 5 5 5"/></svg>';

export function createPanel({ id, className, title, containerId, closeBtnId, closeIcon = ICON_CLOSE, closeLabel = '' }) {
  const panel = document.createElement('div');
  panel.id = id;
  panel.className = className;
  const closeTitle = closeLabel || 'Close';
  const closeText = closeLabel ? `<span class="${className}-close-label">${closeLabel}</span>` : '';
  panel.innerHTML =
    `<div class="${className}-content">` +
      `<div class="${className}-navbar">` +
        `<h1 class="${className}-title">${title}</h1>` +
        `<div class="${className}-navbar-right">` +
          `<button type="button" class="${className}-close-btn" id="${closeBtnId}" title="${closeTitle}" aria-label="${closeTitle}">${closeIcon}${closeText}</button>` +
        `</div>` +
      `</div>` +
      `<div class="${className}-body" id="${containerId}"></div>` +
    `</div>`;

  document.body.appendChild(panel);

  function closePanel() {
    panel.classList.remove('open');
  }

  function escHandler(e) {
    if (e.key === 'Escape' && panel.classList.contains('open')) closePanel();
  }

  panel.querySelector('#' + closeBtnId).addEventListener('click', closePanel);
  panel.addEventListener('click', (e) => {
    if (e.target === panel) closePanel();
  });

  document.addEventListener('keydown', escHandler);
  panel._escCleanup = () => document.removeEventListener('keydown', escHandler);

  return {
    panel,
    container: panel.querySelector('#' + containerId)
  };
}

export function createGitPanel() {
  return createPanel({
    id:          'gitToolPanel',
    className:   'git-tool-panel',
    title:       '<svg class="git-tool-panel-title-icon" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="5" cy="4" r="2"/><circle cx="15" cy="16" r="2"/><path d="M5 6v8a4 4 0 0 0 4 4h6"/></svg><span>Git Tool</span>',
    containerId: 'gitToolContainer',
    closeBtnId:  'closeGitToolBtn',
    closeIcon:   ICON_BACK,
    closeLabel:  'Back'
  });
}

export function createSymbolIndexPanel() {
  return createPanel({
    id:          'symbolIndexPanel',
    className:   'symbol-index-panel',
    title:       '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="width:18px;height:18px;vertical-align:middle;margin-right:6px"><circle cx="9" cy="9" r="5"/><path d="M13 13l4 4"/></svg> Symbol Index',
    containerId: 'symbolIndexContainer',
    closeBtnId:  'closeSymbolIndexBtn'
  });
}

export function createDepsPanel() {
  return createPanel({
    id:          'depsPanel',
    className:   'deps-panel',
    title:       '🔗 Dependencies',
    containerId: 'depsContainer',
    closeBtnId:  'closeDepsBtn'
  });
}

export function createLocPanel() {
  return createPanel({
    id:          'locDetectorPanel',
    className:   'loc-detector-panel',
    title:       '📏 LOC Detector',
    containerId: 'locDetectorContainer',
    closeBtnId:  'closeLocDetectorBtn'
  });
}

export function createVideoPanel() {
  return createPanel({
    id:          'videoToolPanel',
    className:   'vt-panel',
    title:       '🎬 Video Compressor',
    containerId: 'videoToolContainer',
    closeBtnId:  'closeVideoToolBtn',
  });
}

export function createGmailPanel() {
  return createPanel({
    id:          'gmailToolPanel',
    className:   'gm-panel',
    title:       'Gmail Inbox',
    containerId: 'gmailToolContainer',
    closeBtnId:  'closeGmailToolBtn',
  });
}

export function createAutomationPanel() {
  return createPanel({
    id:          'automationSketchPanel',
    className:   'as-panel',
    title:       'Automation Sketch',
    containerId: 'automationSketchContainer',
    closeBtnId:  'closeAutomationSketchBtn',
  });
}

export function createAutomationTicketsPanel() {
  return createPanel({
    id: 'automationToolPanel',
    className: 'automation-tool-panel',
    title: 'Automation',
    containerId: 'automationToolContainer',
    closeBtnId: 'closeAutomationToolBtn',
  });
}

export function createCodebaseChatPanel() {
  return createPanel({
    id:          'codebaseChatPanel',
    className:   'cc-panel',
    title:       '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="width:18px;height:18px;vertical-align:middle;margin-right:6px"><path d="M3 3h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2z"/><circle cx="10" cy="9" r="1.5"/><circle cx="6" cy="9" r="1.5"/><circle cx="14" cy="9" r="1.5"/></svg> HelperChat',
    containerId: 'codebaseChatContainer',
    closeBtnId:  'closeCodebaseChatBtn',
  });
}

export function createGithubExplorerPanel() {
  return createPanel({
    id:          'githubExplorerPanel',
    className:   'ge-panel',
    title:       '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="width:18px;height:18px;vertical-align:middle;margin-right:6px"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2"/></svg> GitHub Explorer',
    containerId: 'githubExplorerContainer',
    closeBtnId:  'closeGithubExplorerBtn',
  });
}

export function createOpencodePanel() {
  const panel = document.createElement('div');
  panel.id = 'ocPanel';
  panel.className = 'oc-panel';
  panel.innerHTML = `<div class="oc-panel-content" id="ocPanelContainer"></div>`;
  document.body.appendChild(panel);
  return { panel, container: panel.querySelector('#ocPanelContainer') };
}

export function getOpencodePanel() {
  return document.getElementById('ocPanel');
}

export function createMcpPanel() {
  const panel = document.createElement('div');
  panel.id = 'mcpPanel';
  panel.className = 'mcp-panel-wrapper';
  panel.innerHTML = `<div class="mcp-panel-body" id="mcpContainer"></div>`;
  document.body.appendChild(panel);
  return { panel, container: panel.querySelector('#mcpContainer') };
}

export function createProjectInspectorPanel() {
  return createPanel({
    id:          'projectInspectorPanel',
    className:   'pi-panel',
    title:       '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="width:18px;height:18px;vertical-align:middle;margin-right:6px"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><circle cx="12" cy="8" r="1" fill="currentColor"/></svg> Project Inspector',
    containerId: 'projectInspectorContainer',
    closeBtnId:  'closeProjectInspectorBtn',
  });
}

export function createGraphifyPanel() {
  const panel = document.createElement('div');
  panel.id = 'graphifyPanel';
  panel.className = 'gfy-panel-wrapper';
  panel.innerHTML = `<div class="gfy-panel-body" id="graphifyContainer"></div>`;
  document.body.appendChild(panel);
  panel.addEventListener('click', (e) => {
    if (e.target === panel) panel.classList.remove('open');
  });
  return { panel, container: panel.querySelector('#graphifyContainer') };
}