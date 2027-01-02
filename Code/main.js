const __appStartTime = Date.now();
require('./utils/log').install();

process.on('uncaughtException', (err) => {
  console.error('[Main] Uncaught exception:', err.message);
  console.error(err.stack);
});
process.on('unhandledRejection', (reason) => {
  console.error('[Main] Unhandled rejection:', reason?.message || String(reason));
});

const { app, BrowserWindow, Tray, Menu, ipcMain, shell, screen, Notification } = require('electron');
const path = require('path');

app.setName('ES Code');
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? 'com.eric.helpertool' : 'com.eric.helpertool.dev');
app.setPath('userData', path.join(app.getPath('appData'), 'helper-tool'));

// -- IPC timing wrapper (Phase 0 instrumentation) --
const _origHandle = ipcMain.handle.bind(ipcMain);
ipcMain.handle = function (channel, handler) {
  return _origHandle(channel, async (event, ...args) => {
  const start = performance.now();
  try {
    return await handler(event, ...args);
  } finally {
    const duration = performance.now() - start;
    if (duration > 10) {
    console.warn(`[Perf] IPC ${channel}: ${duration.toFixed(1)}ms`);
    }
  }
  });
};

const config = require('./config/config.js');
const fileOps = require('./utils/fileOps.js');
const docignoreUtils = require('./utils/docignore.js');
const codeOps = require('./utils/codeOps.js');

// Lazy-loaded IPC modules (loaded on first use in registerAllIpc)
let terminalIpc = null;
let symbolIndexIpc = null;
let graphifyIpc = null;
const indexerProxy = require('./ipc/indexerProxy.js');
const workerProxy = require('./ipc/workerProxy.js');

const { initDatabase } = require('./database/db.js');
const { initChatDb, closeChatDb } = require('./database/chatDb.js');
const { initErrorCopDb } = require('./database/errorCopDb.js');
const prefetchService = require('./ipc/prefetchService.js');
const serviceTrackerIpc = require('./ipc/serviceTracker_ipc.js');
const bridgeToken = require('./utils/bridge-token.js');
const { createFlowServer } = require('./utils/flowServer.js');
const { HELPER_PORT } = require('./utils/bridgeConfig.js');
const ticketStore = require('./utils/ticketStore.js');
const flowHistory = require('./utils/flowHistory.js');
const { createAutomationHandler } = require('./utils/automation-handler.js');

// Features whose code talks to the indexer process (indexer-service/indexer.js).
// The process only runs while at least one of them is enabled.
const INDEXER_FLAGS = ['symbolIndex', 'codebbaseChat', 'codebaseMap', 'graphify'];

function readFeatures() {
  try { return config.readConfig()?.features ?? null; } catch (_) { return null; }
}

// null features (first launch) means everything is on
function indexerWanted(feats) {
  return !feats || INDEXER_FLAGS.some((id) => feats[id] !== false);
}

// ----------------------------
// GPU / MEMORY REDUCTION FLAGS
// Must be set BEFORE app.whenReady()
// ----------------------------
app.commandLine.appendSwitch('disable-gpu-sandbox');
app.commandLine.appendSwitch('num-raster-threads', '1');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-features', 'TranslateUI,AutofillServerCommunication');
app.commandLine.appendSwitch('enable-features', 'SharedArrayBuffer');

let mainWindow;
let tray;
let flowServer;

function getMainWindow() { return mainWindow; }

// ----------------------------
// SINGLE INSTANCE LOCK
// ----------------------------
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.on('window-all-closed', (e) => {
    e.preventDefault();
  });

  app.whenReady().then(async () => {
    performance.mark('app:ready');
    console.log('[Main] App is ready');

    bridgeToken.loadOrCreateToken();
    ticketStore.init(app);
    flowHistory.init(app);
    const automationHandler = createAutomationHandler({
      ticketStore,
      docignoreUtils,
      fileOps,
      onTransition: (ticket, _from, to) => {
        if (!['awaiting_human_review', 'failed'].includes(to)) return;
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFocused()) return;
        const notification = new Notification({
          title: to === 'awaiting_human_review' ? 'Automation review needed' : 'Automation ticket failed',
          body: to === 'awaiting_human_review'
            ? ticket.repoName + ' · ' + ticket.appliedFiles.length + ' file(s) applied'
            : ticket.repoName + ' · ' + (ticket.error || 'Ticket failed'),
        });
        notification.on('click', () => {
          if (!mainWindow || mainWindow.isDestroyed()) return;
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
          mainWindow.webContents.send('automation:focus-ticket', ticket.id);
        });
        notification.show();
      },
      send: (channel, payload) => {
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
          mainWindow.webContents.send(channel, payload);
        }
      },
    });
    flowServer = createFlowServer({
      handleEvent: automationHandler.handleEvent,
      getRepos: () => {
        const cfg = config.readConfig() || {};
        const projects = cfg.projects && typeof cfg.projects === 'object' ? cfg.projects : {};
        return Object.keys(projects).map((repoPath) => ({
          path: repoPath,
          name: path.basename(repoPath),
          active: cfg.activeProject === repoPath,
        }));
      },
    });
    flowServer.listen(HELPER_PORT).then((port) => {
      console.log('[bridge] helper listening on 127.0.0.1:' + port);
    }).catch((err) => {
      console.error('[bridge] helper server failed to start:', err.message);
    });

    const indexerDbPath = path.join(app.getPath('userData'), 'symbol-index', 'index.db');

    // Start or stop the indexer process to match the enabled features
    const syncIndexer = (feats) => {
      const map = feats === undefined ? readFeatures() : feats;
      if (indexerWanted(map)) {
        indexerProxy.start(indexerDbPath);
      } else {
        indexerProxy.stop();
        try { require('./indexer/watcher.js').destroyAllWatchers(); } catch (_) {}
        console.log('[Main] Indexer stopped: no enabled feature needs it');
      }
    };

    // Keep the indexer off from the start when no enabled feature needs it
    if (!indexerWanted(readFeatures())) indexerProxy.stop();

    // Indexer + prefetch - deferred until first repo selection (or 15s fallback)
    let _indexerStarted = false;
    const startIndexerAndPrefetch = (repoPath) => {
      if (_indexerStarted) return;
      _indexerStarted = true;
      if (indexerWanted(readFeatures())) {
        indexerProxy.start(indexerDbPath);
      } else {
        console.log('[Main] Indexer not started: no enabled feature needs it');
      }
      prefetchService.registerIpc();
      setTimeout(() => {
        prefetchService.start(indexerDbPath, repoPath || '', getMainWindow);
      }, 800);
    };

    registerAllIpc(startIndexerAndPrefetch, syncIndexer, automationHandler);

    try {
      createTray();
    } catch (e) {
      console.error('[Tray] createTray failed:', e);
    }

    // -- Start DB init before window creation --
    // Each init*Db yields internally before sync I/O, so the event loop
    // processes renderer IPC between them. Running in parallel lets them
    // all start their async file reads concurrently.
    const dbPromise = Promise.all([
      initDatabase(app),
      initChatDb(app),
      initErrorCopDb(app),
    ]);

    // -- Worker fork (non-blocking) --
    workerProxy.start();

    // -- Create window --
    createWindow();
    serviceTrackerIpc.setWindow(mainWindow);

    mainWindow.webContents.once('did-finish-load', () => {
      performance.mark('startup:renderer-loaded');
      performance.measure('startup:critical-path', 'app:ready', 'startup:renderer-loaded');
      const measures = performance.getEntriesByType('measure').filter(m => m.name.startsWith('startup:'));
      for (const m of measures) {
        console.log(`[Perf] ${m.name}: ${m.duration.toFixed(1)}ms`);
      }
      serviceTrackerIpc.updateService('database', 'running', 'Initializing database...');
      dbPromise.then(async () => {
        setTimeout(async () => {
          try {
          const termIpc = require('./ipc/terminal_ipc');
          const engine = termIpc.getErrorEngine();
          if (engine) engine.getStorage().cleanupStaleSessions();
          } catch (e) {
          console.error('[Main] cleanupStaleSessions failed:', e);
          }
        }, 0);
        const { getDbPath } = require('./database/db.js');
        const _p = getDbPath();
        try {
          const { size } = await require('fs').promises.stat(_p);
          console.log('[DB] size:', (size / 1024 / 1024).toFixed(2), 'MB at', _p);
        } catch {
          console.log('[DB] size: 0 MB at', _p);
        }
        serviceTrackerIpc.updateService('database', 'done');

        // Start indexer+prefetch for already-active project
        const activeProject = config.readConfig()?.activeProject;
        if (activeProject) {
          startIndexerAndPrefetch(activeProject);
        } else {
          setTimeout(() => startIndexerAndPrefetch(''), 15000);
        }
      }).catch(err => {
        console.error('[Main] Failed to init DB:', err);
        serviceTrackerIpc.updateService('database', 'failed', err.message);
      });
    });

    console.log('[Main] ES Code app running...');

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  }).catch((e) => {
    console.error('[Main] Fatal error during app startup:', e);
    try {
      if (!tray) createTray();
    } catch (_) {}
  });

  app.on('before-quit', () => {
    config.flushConfig();
    if (flowServer) flowServer.close().catch((err) => {
      console.error('[bridge] helper server failed to close:', err.message);
    });
    cleanupAndExit(false);
  });
}

// ----------------------------
// Register all IPC modules
// Staggered to free event loop for first paint + renderer init
// ----------------------------
require('./ipc/bootLog.js').install(__appStartTime);
function registerAllIpc(onRepoSelected, syncIndexer, automationHandler) {
  const shared = { app, config, fileOps, docignoreUtils, codeOps, getMainWindow, onRepoSelected };

  const startupQueue = require('./ipc/startupQueue.js');
  startupQueue.init(getMainWindow);

  ipcMain.handle('get-app-start-time', () => __appStartTime);

  const safeRegister = (name, fn) => {
    try { fn(); } catch (e) { console.error(`[IPC] Failed to register ${name}:`, e); }
  };

  safeRegister('automationTickets_ipc', () => require('./ipc/automationTickets_ipc.js').register({
    app,
    config,
    getMainWindow,
    automationHandler,
    send: (channel, payload) => {
      const win = getMainWindow();
      if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, payload);
    },
  }));

  const runSpread = (steps, gapMs) => {
    let i = 0;
    const next = () => {
      if (i >= steps.length) return;
      const step = steps[i];
      i += 1;
      try {
        step();
      } catch (e) {
        console.error('[IPC] startup step failed:', e);
      }
      setTimeout(next, gapMs);
    };
    next();
  };

  // Feature-gated IPC modules. null features (first launch) means everything is on.
  const featureOn = (feats, flags) => !feats || flags.some((id) => feats[id] !== false);
  const registeredFeatureIpc = new Set();

  const FEATURE_IPC = [
    { name: 'workspace_ipc',    tier: 1, flags: ['workspaceTool', 'codeswampChat'],          load: () => require('./ipc/workspace_ipc.js').register(shared) },
    { name: 'apitool_ipc',      tier: 1, flags: ['apiTool', 'swagger'],                      load: () => require('./ipc/apitool_ipc.js').register(shared) },
    { name: 'canvas_ipc',       tier: 1, flags: ['canvasTool'],                              load: () => require('./ipc/canvas_ipc.js').register() },
    { name: 'env_ipc',          tier: 1, flags: ['envManager'],                              load: () => require('./ipc/env_ipc.js').register() },
    { name: 'github_ipc',       tier: 1, flags: ['githubExplorer'],                          load: () => require('./ipc/github_ipc.js').register() },
    { name: 'codebbaseChat_ipc',tier: 1, flags: ['codebbaseChat'],                           load: () => require('./ipc/codebbaseChat_ipc.js').register() },
    { name: 'projectInspector', tier: 1, flags: ['projectInspector', 'apiTool'],             load: () => require('./project-inspector/ipc.js').register() },
    { name: 'researcher_ipc',   tier: 1, flags: ['researcherTool'],                          load: () => { const r = require('./ipc/researcher_ipc.js'); r.register(shared); } },
    { name: 'profile',          tier: 1, flags: ['profileTool'],                             load: () => require('./ipc/profile.js').register(shared) },

    { name: 'symbolIndex_ipc',  tier: 2, flags: ['symbolIndex'],                             load: () => { symbolIndexIpc = require('./ipc/symbolIndex_ipc.js'); Promise.resolve(symbolIndexIpc.register(shared)).catch((e) => console.error('[IPC] symbolIndex_ipc failed:', e)); } },
    { name: 'fileseeder_ipc',   tier: 2, flags: ['fileSeeder', 'globalSeeder', 'flowTool'],  load: () => require('./ipc/fileseeder_ipc.js').register(shared) },
    { name: 'loc_ipc',          tier: 2, flags: ['locDetector'],                             load: () => require('./ipc/loc_ipc.js').register(shared) },
    { name: 'portManager',      tier: 2, flags: ['portManagerTool'],                         load: () => require('./ipc/portManager.js').register() },
    { name: 'dbInspector_ipc',  tier: 2, flags: ['dbInspector'],                             load: () => require('./ipc/dbInspector_ipc.js').register(shared) },
    { name: 'teamActivityFeed', tier: 2, flags: ['teamActivityTool'],                        load: () => require('./ipc/teamActivityFeed.js').register() },
    { name: 'video_ipc',        tier: 2, flags: ['videoTool'],                               load: () => require('./ipc/video_ipc.js').register(shared) },
    { name: 'image_ipc',        tier: 2, flags: ['videoTool'],                               load: () => require('./ipc/image_ipc.js').register(shared) },
    { name: 'automation_ipc',   tier: 2, flags: ['automationSketch'],                        load: () => require('./ipc/automation_ipc.js').register() },
    { name: 'docker_ipc',       tier: 2, flags: ['dockerTool'],                              load: () => require('./ipc/docker_ipc.js').register() },
    { name: 'gmail_ipc',        tier: 2, flags: ['gmailTool', 'codebbaseChat'],              load: () => require('./ipc/gmail_ipc.js').register(shared) },
    { name: 'codebaseMap_ipc',  tier: 2, flags: ['codebaseMap'],                             load: () => require('./ipc/codebaseMap_ipc.js').register() },
    { name: 'graphify_ipc',     tier: 2, flags: ['graphify'],                                load: () => { graphifyIpc = require('./ipc/graphify_ipc.js'); graphifyIpc.register({ app }); } },
    { name: 'blueprintLibrary', tier: 2, flags: ['blueprintLibraryTool'],                    load: () => require('./ipc/blueprintLibrary/index.js').register() },
  ];

  const pendingFeatureModules = (tier) => {
    let feats = null;
    try { feats = config.readConfig()?.features ?? null; } catch (_) {}
    return FEATURE_IPC.filter((m) => (!tier || m.tier === tier) && !registeredFeatureIpc.has(m.name) && featureOn(feats, m.flags));
  };

  const registerFeatureIpc = (tier) => {
    for (const m of pendingFeatureModules(tier)) {
      registeredFeatureIpc.add(m.name);
      safeRegister(m.name, m.load);
    }
  };

  const featureSteps = (tier) => pendingFeatureModules(tier).map((m) => () => {
    if (registeredFeatureIpc.has(m.name)) return;
    registeredFeatureIpc.add(m.name);
    safeRegister(m.name, m.load);
  });

  // Called by features-set so newly enabled features work without an app restart,
  // and so the indexer process follows the enabled features
  shared.onFeaturesChanged = (feats) => {
    registerFeatureIpc();
    if (typeof syncIndexer === 'function') syncIndexer(feats);
  };

  // Tier 0: Eager - needed before first paint
  safeRegister('features_ipc', () => require('./ipc/features_ipc.js').register(shared));
  safeRegister('repo_ipc', () => require('./ipc/repo_ipc.js').register(shared));
  require('./ipc/harness_ipc.js').register(shared);
  terminalIpc = require('./ipc/terminal_ipc.js'); terminalIpc.register(shared);
  serviceTrackerIpc.register();
  require('./ipc/opencode_ipc.js').register(shared);

  // Tier 1 (100ms): core modules + enabled common tools
  setTimeout(() => {
    safeRegister('secrets_ipc',     () => require('./ipc/secrets_ipc.js').register(shared));
    safeRegister('watcher_ipc',     () => require('./ipc/watcher_ipc.js').register(getMainWindow));
    safeRegister('git_ipc',         () => require('./ipc/git_ipc.js').register(shared));
    safeRegister('generate_ipc',    () => require('./ipc/generate_ipc.js').register(shared));
    safeRegister('codebaseManager', () => require('./ipc/codebaseManager_ipc.js').register());
    safeRegister('prompts_ipc',     () => require('./ipc/prompts_ipc.js').register({ app }));
    safeRegister('shortcut_ipc',    () => require('./ipc/shortcut_ipc.js').register(shared));
    registerFeatureIpc(1);
    performance.mark('tier1:done');
    performance.measure('startup:tier1-ready', 'app:ready', 'tier1:done');
    console.log(`[Perf] Tier 1 (${performance.getEntriesByName('startup:tier1-ready')[0]?.duration.toFixed(1)}ms): core + enabled IPC modules loaded`);
  }, 100);

  // Tier 1b (600ms): Error Cop - before user can open terminal but not blocking first paint
  setTimeout(() => {
    safeRegister('error_cop_ipc',   () => require('./ipc/error_cop_ipc.js').register({ app, getMainWindow }));
  }, 600);

  // Tier 2 (after 4s and after boot): heavy / rarely used tools, one module per tick
  setTimeout(() => {
    const steps = [
      () => safeRegister('docignoreManager', () => require('./ipc/docignoreManager_ipc.js').register(shared)),
      () => safeRegister('gemini_ipc', () => require('./ipc/gemini_ipc.js').register()),
    ].concat(featureSteps(2));
    steps.push(() => console.log('[Main] Tier 2: enabled heavy IPC modules loaded'));
    startupQueue.whenBooted().then(() => runSpread(steps, 25));
  }, 4000);

  // Window control IPC (registered once, outside createWindow)
  ipcMain.on('window:minimize', () => mainWindow?.minimize());
  ipcMain.on('window:maximize', () => {
    if (!mainWindow) return;
    mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize();
  });
  ipcMain.on('window:close', () => mainWindow?.close());

  ipcMain.handle('shell:openExternal', (event, url) => {
    if (typeof url === 'string' && (url.startsWith('http://') || url.startsWith('https://'))) {
      shell.openExternal(url);
    }
  });
}

// ----------------------------
// Window
// ----------------------------
function fitToWorkArea(win) {
  const display = screen.getDisplayMatching(win.getBounds());
  win.setBounds(display.workArea);
}

function createWindow() {
  console.log('[Main] Creating main window...');
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false,
    frame: false,
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'es-code.ico' : 'es-code.png'),
    maximizable: true,
    minimizable: true,
    backgroundThrottling: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: false,
      enableWebSQL: false,
      webviewTag: true,
      devTools: process.env.NODE_ENV !== 'production',
    }
  });

  // The IDE browser view embeds the user's own dev server in a <webview>.
  // Guests never get the preload bridge or Node, and can only start on http(s).
  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    delete webPreferences.preload;
    delete webPreferences.preloadURL;
    webPreferences.nodeIntegration = false;
    webPreferences.nodeIntegrationInSubFrames = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    const src = String(params.src || '');
    if (src && !/^https?:\/\//i.test(src)) event.preventDefault();
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Chromium persists page zoom per URL. The dev page and the packaged
  // app.asar page have different URLs, so their saved zoom drifts apart.
  // Pin native zoom to 100% and keep it there; Ctrl +/- is handled by the
  // in-app zoom manager (--ui-zoom, stored in shared localStorage).
  const wc = mainWindow.webContents;
  const pinZoom = () => {
    try { wc.setZoomLevel(0); } catch (_) {}
  };
  wc.on('dom-ready', pinZoom);
  wc.on('did-finish-load', pinZoom);
  wc.on('zoom-changed', pinZoom);

  mainWindow.once('ready-to-show', () => mainWindow.show());

  try {
    require('./ipc/hibernate.js').attach(mainWindow);
  } catch (e) {
    console.error('[Hibernate] attach failed:', e);
  }

  // Immediately size to the display's workArea to avoid the frameless
  // maximize overflow bug on Windows (invisible resize-border padding
  // pushes content past visible screen area).
  fitToWorkArea(mainWindow);

  // Prevent handler accumulation if createWindow is called more than once
  mainWindow.removeAllListeners('close');
  mainWindow.on('close', (e) => {
    e.preventDefault();
    mainWindow.hide();
    console.log('[Main] Main window hidden instead of close');
  });

  mainWindow.on('minimize', () => {
    mainWindow.webContents.setFrameRate(1);
  });

  mainWindow.on('restore', () => {
    mainWindow.webContents.setFrameRate(60);
  });

  // Power save when hidden to tray (close button -> hide -> tray)
  mainWindow.on('hide', () => {
    mainWindow.webContents.setFrameRate(1);
  });
  mainWindow.on('show', () => {
    mainWindow.webContents.setFrameRate(60);
  });

  // Notify renderer when maximized state changes
  mainWindow.on('maximize', () => {
    fitToWorkArea(mainWindow);
    mainWindow.webContents.send('window:maximize-changed', true);
  });
  mainWindow.on('unmaximize', () => mainWindow.webContents.send('window:maximize-changed', false));
  mainWindow.webContents.on('unresponsive', () => { console.warn('[Main] renderer unresponsive'); mainWindow.webContents.send('app:unresponsive'); });
  mainWindow.webContents.on('render-process-gone', (e, details) => { console.warn('[Main] render-process-gone', details); mainWindow.webContents.send('app:render-gone', details); });
  mainWindow.webContents.on('did-fail-load', (e, code, desc) => { console.warn('[Main] did-fail-load', code, desc); });
}

// ----------------------------
// Tray
// ----------------------------
function createTray() {
  console.log('[Tray] Creating tray icon...');
  tray = new Tray(path.join(__dirname, 'assets', 'es-code.png'));

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open Helper',
      click: () => {
        if (!mainWindow) createWindow();
        mainWindow.show();
        mainWindow.focus();
      }
    },
    { type: 'separator' },
    { label: 'Select Previous Repo', submenu: getPreviousReposMenu() },
    { type: 'separator' },
    {
      label: 'Exit',
      click: () => {
        try {
          const repoConsole = require('./ipc/repoConsole_ipc.js');
          if (repoConsole.hasRunning()) {
            const { dialog } = require('electron');
            const choice = dialog.showMessageBoxSync({
              type: 'warning',
              buttons: ['Stop jobs and exit', 'Cancel'],
              defaultId: 1,
              cancelId: 1,
              title: 'Repo Console job running',
              message: 'A Repo Console job is still running.',
              detail: 'Exiting now will stop it.'
            });
            if (choice !== 0) return;
          }
        } catch (e) {
          console.error('[Tray] Running-job check failed:', e);
        }
        tray.destroy();
        cleanupAndExit(true);
        app.exit(0);
      }
    }
  ]);

  tray.setToolTip('ES Code');
  tray.setContextMenu(contextMenu);
  console.log('[Tray] Tray menu created');
}

// ----------------------------
// Previous Repos Menu
// ----------------------------
function getPreviousReposMenu() {
  let cfg;
  try {
    cfg = config.readConfig();
  } catch (e) {
    console.error('[Config] readConfig failed in getPreviousReposMenu:', e);
  }

  const submenu = [];
  const projects = (cfg && cfg.projects) ? cfg.projects : {};

  for (const repoPath in projects) {
    submenu.push({
      label: path.basename(repoPath),
      click: () => {
        const liveCfg = config.readConfig() || {};
        liveCfg.activeProject = repoPath;
        config.writeConfig(liveCfg);
      }
    });
  }

  if (submenu.length === 0) {
    submenu.push({ label: 'No previous repos', enabled: false });
  }

  return submenu;
}

function cleanupAndExit(deleteIndex) {
  try { require('./ipc/repoConsole_ipc.js').stopAll({ hard: true }); } catch (_) {}
  if (deleteIndex) {
    try {
      const dbModule = require('./database/db.js');
      const db = dbModule.getDb();
      if (db) {
        db.run('PRAGMA foreign_keys=ON');
        db.run('DELETE FROM repositories');
        dbModule.save();
      }
    } catch (_) {}
    try {
      const flagsPath = path.join(app.getPath('userData'), 'symbol-index', '.restore-flags.json');
      if (require('fs').existsSync(flagsPath)) {
        require('fs').unlinkSync(flagsPath);
      }
    } catch (_) {}
  }
  try { const db = require('./database/db.js'); db.close(); } catch (_) {}
  try { closeChatDb(); } catch (_) {}
  try { const watcher = require('./indexer/watcher.js'); watcher.destroyAllWatchers(); } catch (_) {}
  try { require('./ipc/prefetchService.js').stop(); } catch (_) {}
  try { workerProxy.stop(); } catch (_) {}
  try { indexerProxy.stop(); } catch (_) {}
  try { graphifyIpc.shutdown(); } catch (_) {}
  try { require('./ipc/researcher_ipc.js').cleanup(); } catch (_) {}
}
try {
  require('./ipc/openWith.js').install({ getMainWindow });
} catch (e) {
  console.error('[OpenWith] install failed:', e);
}

app.whenReady().then(() => {
  try {
    require('./ipc/ideBrowser_ipc.js').register({ getMainWindow });
  } catch (e) {
    console.error('[IPC] Failed to register ideBrowser_ipc:', e);
  }
});

app.whenReady().then(() => {
  try {
  require('./ipc/repoConsole_ipc.js').register({ app, config, getMainWindow });
  } catch (e) {
  console.error('[IPC] Failed to register repoConsole_ipc:', e);
  }
});
try {
  require('./ipc/perfMonitor.js').install();
} catch (e) {
  console.error('[Perf] Performance monitor failed to install:', e.message);
}
app.whenReady().then(() => {
  try {
  require('./ipc/security_ipc.js').register({ app, config, getMainWindow });
  } catch (e) {
  console.error('[IPC] Failed to register security_ipc:', e);
  }
});
app.whenReady().then(() => {
  try {
  require('./ipc/ide_ipc.js').register();
  } catch (e) {
  console.error('[IPC] Failed to register ide_ipc:', e);
  }
});
app.whenReady().then(() => {
  try {
  require('./ipc/gitAccounts_ipc.js').register();
  } catch (e) {
  console.error('[IPC] Failed to register gitAccounts_ipc:', e);
  }
});
app.on('browser-window-created', (_event, win) => {
  win.on('hide', () => {
  try {
    if (win !== getMainWindow()) return;
    if (win.isDestroyed() || win.webContents.isDestroyed()) return;
    win.webContents.send('ide:windowHidden');
  } catch (_) {}
  });
});
app.whenReady().then(() => {
  try {
  require('./ipc/ideExt_ipc.js').register();
  } catch (e) {
  console.error('[IPC] Failed to register ideExt_ipc:', e);
  }
});
app.whenReady().then(() => {
  try {
  require('./ipc/ideWatch_ipc.js').register();
  } catch (e) {
  console.error('[IPC] Failed to register ideWatch_ipc:', e);
  }
});
app.whenReady().then(() => {
  try {
  require('./ipc/versions_ipc.js').register();
  } catch (e) {
  console.error('[IPC] Failed to register versions_ipc:', e);
  }
});
app.whenReady().then(() => {
  try {
  require('./ipc/reqLibrary_ipc.js').register({ app });
  } catch (e) {
  console.error('[IPC] Failed to register reqLibrary_ipc:', e);
  }
});
app.whenReady().then(() => {
  try {
  require('./ipc/deploy_ipc.js').register({ app, getMainWindow });
  } catch (e) {
  console.error('[IPC] Failed to register deploy_ipc:', e);
  }
});
app.on('before-quit', () => {
  try { require('./ipc/deploy_ipc.js').cleanup(); } catch (_) {}
});
app.whenReady().then(() => {
  try {
    require('./ipc/storageInspector_ipc.js').register({ app, config });
  } catch (e) {
    console.error('[IPC] Failed to register storageInspector_ipc:', e);
  }
});
app.whenReady().then(() => {
  try {
    require('./ipc/recentRepos_ipc.js').register({ config });
  } catch (e) {
    console.error('[IPC] Failed to register recentRepos_ipc:', e);
  }
});
app.whenReady().then(() => {
  try {
    require('./ipc/ecoAttach_ipc.js').register();
  } catch (e) {
    console.error('[IPC] Failed to register ecoAttach_ipc:', e);
  }
});
app.whenReady().then(() => {
  try {
    require('./ipc/repoDetails_ipc.js').register();
  } catch (e) {
    console.error('[IPC] Failed to register repoDetails_ipc:', e);
  }
});
app.whenReady().then(() => {
  try {
    require('./ipc/pdfMaster_ipc.js').register({ app, getMainWindow });
  } catch (e) {
    console.error('[IPC] Failed to register pdfMaster_ipc:', e);
  }
});
app.on('before-quit', () => {
  try { require('./ipc/pdfMaster_ipc.js').cleanup(); } catch (_) {}
});
app.whenReady().then(() => {
  try {
    require('./utils/passiveMode.js').registerIpc();
  } catch (e) {
    console.error('[IPC] Failed to register passive mode:', e);
  }
});
app.whenReady().then(() => {
  try {
    require('./ipc/projectReady_ipc.js').register({ app });
  } catch (e) {
    console.error('[IPC] Failed to register projectReady_ipc:', e);
  }
});
app.whenReady().then(() => {
  try {
    require('./ipc/deployLive_ipc.js').register();
  } catch (e) {
    console.error('[IPC] Failed to register deployLive_ipc:', e);
  }
});
