const { contextBridge, ipcRenderer } = require('electron');

// Inline all bridge modules directly (no require() calls)


const repoBridge = {
    selectRepo:          ()              => ipcRenderer.invoke('select-repo'),
    selectFolder:        ()              => ipcRenderer.invoke('select-folder'),
    getFolderTree:       (repoPath)      => ipcRenderer.invoke('getFolderTree', repoPath),
    clearFolderTreeCache:(repoPath)      => ipcRenderer.invoke('clear-folder-tree-cache', repoPath),
    getUserDataPath:     ()              => ipcRenderer.invoke('get-user-data-path'),
    openDocignore:       (repoPath)      => ipcRenderer.invoke('open-docignore', repoPath),
    openGlobalDocignore: ()              => ipcRenderer.invoke('open-global-docignore'),
    getDocignore:        (repoPath)      => ipcRenderer.invoke('get-docignore', repoPath),
    getLastSelected:     ()              => ipcRenderer.invoke('get-last-selected'),
    setLastSelected:     (items)         => ipcRenderer.invoke('set-last-selected', items),
    getAppStartTime:     ()              => ipcRenderer.invoke('get-app-start-time'),
    getActiveProject:    ()              => ipcRenderer.invoke('get-active-project'),
    readFile:            (filePath)      => ipcRenderer.invoke('read-file', filePath),
    writeFile:           (filePath, content) => ipcRenderer.invoke('write-file', filePath, content),
    saveFileDialog:      (actionType)    => ipcRenderer.invoke('save-file-dialog', actionType),
    getIgnoredExtensions: ()             => ipcRenderer.invoke('get-ignored-extensions'),
    setIgnoredExtensions: (exts)         => ipcRenderer.invoke('set-ignored-extensions', exts),
    getFolderFilters:    ()              => ipcRenderer.invoke('get-folder-filters'),
    setFolderFilters:    (filters)       => ipcRenderer.invoke('set-folder-filters', filters),
    getRecentRepos:      ()              => ipcRenderer.invoke('repos:recent', 30),
    setActiveProject:    (repoPath)      => ipcRenderer.invoke('set-active-project', repoPath),
    getSessionNotes:     ()              => ipcRenderer.invoke('get-session-notes'),
    setSessionNotes:     (text)          => ipcRenderer.invoke('set-session-notes', text),
    setSessionNotesPassword: (hash)      => ipcRenderer.invoke('set-session-notes-password', hash),
    getSessionNotesPassword: ()          => ipcRenderer.invoke('get-session-notes-password'),
    verifySessionNotesPassword: (password) => ipcRenderer.invoke('verify-session-notes-password', password),
};

const generateBridge = {
    generate: (actionType, repoPath, items, filePath, minify = false, promptText = '') =>
        ipcRenderer.invoke('generate', actionType, repoPath, items, filePath, minify, promptText),

    onProgressUpdate: (callback) => {
        ipcRenderer.removeAllListeners('progress-update');
        ipcRenderer.on('progress-update', (event, percent) => {
            const validPercent = Math.min(Math.max(Math.round(percent), 0), 100);
            callback(validPercent);
        });
    },

    onPrefetchReady: (callback) => {
        ipcRenderer.removeAllListeners('prefetch:ready');
        ipcRenderer.on('prefetch:ready', (event, { key, ttl }) => callback(key, ttl));
    },

    getPrefetchData: (key) => ipcRenderer.invoke('prefetch:get', key),

    onPrefetchUpdate: (callback) => {
        ipcRenderer.removeAllListeners('prefetch:ready');
        ipcRenderer.on('prefetch:ready', (event, { key, ttl }) => callback(key, null, ttl));
    },
};

const featuresBridge = {
    featuresGet:  ()  => ipcRenderer.invoke('features-get'),
    featuresSet: (f) => ipcRenderer.invoke('features-set', f),
};

const secretsBridge = {
    secretsHasPassword:    ()            => ipcRenderer.invoke('secrets-has-password'),
    secretsSetPassword:    (pw)          => ipcRenderer.invoke('secrets-set-password', pw),
    secretsVerifyPassword: (pw)          => ipcRenderer.invoke('secrets-verify-password', pw),
    secretsResetPassword:  (old, nw)     => ipcRenderer.invoke('secrets-reset-password', old, nw),
    secretsGetAll:         ()            => ipcRenderer.invoke('secrets-get-all'),
    secretsAdd:            (n, v)        => ipcRenderer.invoke('secrets-add', n, v),
    secretsUpdate:         (id, n, v)    => ipcRenderer.invoke('secrets-update', id, n, v),
    secretsDelete:         (id)          => ipcRenderer.invoke('secrets-delete', id),
    notesLoad:             ()            => ipcRenderer.invoke('notes-load'),
    notesSave:             (notes)       => ipcRenderer.invoke('notes-save', notes),
};

const apitoolBridge = {
    apiToolGetAll:  ()      => ipcRenderer.invoke('apiToolGetAll'),
    apiToolSaveAll: (apis)  => ipcRenderer.invoke('apiToolSaveAll', apis),
};

const workspaceBridge = {
    workspaceGetAll:        ()      => ipcRenderer.invoke('workspaceGetAll'),
    workspaceSaveAll:       (data)  => ipcRenderer.invoke('workspaceSaveAll', data),
    workspaceExportBackup:  ()      => ipcRenderer.invoke('workspaceExportBackup'),
    workspaceImportBackup:  ()      => ipcRenderer.invoke('workspaceImportBackup'),
};

const gitBridge = {
    git: {
        status:      (repoPath)                    => ipcRenderer.invoke('git:status', repoPath),
        stage:       (repoPath, filePaths)         => ipcRenderer.invoke('git:stage', repoPath, filePaths),
        unstage:     (repoPath, filePaths)         => ipcRenderer.invoke('git:unstage', repoPath, filePaths),
        commit:      (repoPath, message, filePaths) => ipcRenderer.invoke('git:commit', repoPath, message, filePaths),
        push:        (repoPath)                    => ipcRenderer.invoke('git:push', repoPath),
        diff:        (repoPath, filePath)          => ipcRenderer.invoke('git:diff', repoPath, filePath),
        log:         (repoPath, maxCount)          => ipcRenderer.invoke('git:log', repoPath, maxCount || 50),
        fileLog:     (repoPath, filePath, maxCount) => ipcRenderer.invoke('git:file-log', repoPath, filePath, maxCount || 50),
        fileContent: (repoPath, commitHash, filePath) => ipcRenderer.invoke('git:file-content', repoPath, commitHash, filePath),
        diffCommits: (repoPath, oldCommit, newCommit, filePath) => ipcRenderer.invoke('git:diff-commits', repoPath, oldCommit, newCommit, filePath),
        checkConnectivity: (repoPath, filePaths)   => ipcRenderer.invoke('git:groupConnectivity', repoPath, filePaths),
        checkUpstream: (repoPath)                     => ipcRenderer.invoke('git:checkUpstream', { repoPath }),
        pushSetUpstream: (repoPath)                   => ipcRenderer.invoke('git:pushSetUpstream', { repoPath }),
        watch: (repoPath, callback) => {
            ipcRenderer.removeAllListeners('git:changed');
            ipcRenderer.on('git:changed', (_event, data) => {
                if (data.repoPath === repoPath) callback(data);
            });
            return ipcRenderer.invoke('git:watch', repoPath);
        },
        unwatch: (repoPath) => {
            ipcRenderer.removeAllListeners('git:changed');
            return ipcRenderer.invoke('git:unwatch', repoPath);
        },
    },
};

const promptsBridge = {
    prompts: {
        load:              () => ipcRenderer.invoke('prompts-load'),
        getApplicable:    (mode) => ipcRenderer.invoke('prompts-getApplicable', mode),
        createCategory:   (payload) => ipcRenderer.invoke('prompts-createCategory', payload),
        updateCategory:   (payload) => ipcRenderer.invoke('prompts-updateCategory', payload),
        deleteCategory:   (payload) => ipcRenderer.invoke('prompts-deleteCategory', payload),
        upsertPrompt:     (payload) => ipcRenderer.invoke('prompts-upsertPrompt', payload),
        deletePrompt:     (payload) => ipcRenderer.invoke('prompts-deletePrompt', payload),
        toggleFavorite:   (payload) => ipcRenderer.invoke('prompts-toggleFavorite', payload),
        togglePin:        (payload) => ipcRenderer.invoke('prompts-togglePin', payload),
    },
};

const symbolIndexBridge = {
    symbolIndex: {
        init:             ()                       => ipcRenderer.invoke('symbolIndex:init'),
        check:            (repoPath)               => ipcRenderer.invoke('symbolIndex:check', repoPath),
        startIndexing:    (repoPath)               => ipcRenderer.invoke('symbolIndex:startIndexing', repoPath),
        getStatus:        (repoPath)               => ipcRenderer.invoke('symbolIndex:getStatus', repoPath),
        search:           (repoPath, query, limit) => ipcRenderer.invoke('symbolIndex:search', repoPath, query, limit),
        getDirtyCount:    (repoPath)               => ipcRenderer.invoke('symbolIndex:getDirtyCount', repoPath),
        reindexDirty:     (repoPath)               => ipcRenderer.invoke('symbolIndex:reindexDirty', repoPath),
        reset:            (repoPath)               => ipcRenderer.invoke('symbolIndex:reset', repoPath),
        delete:           (repoPath)               => ipcRenderer.invoke('symbolIndex:delete', repoPath),
        stopWatcher:      (repoPath)               => ipcRenderer.invoke('symbolIndex:stopWatcher', repoPath),
        getManaged:       ()                       => ipcRenderer.invoke('symbolIndex:getManaged'),
        getSymbolTypes:   (repoPath)               => ipcRenderer.invoke('symbolIndex:getSymbolTypes', repoPath),
        getIndexedFiles:  (repoPath)               => ipcRenderer.invoke('symbolIndex:getIndexedFiles', repoPath),
        getIndexedFileList: (repoPath, limit, offset) => ipcRenderer.invoke('symbolIndex:getIndexedFileList', repoPath, limit, offset),
        getFileSymbols:   (repoPath, filePath)     => ipcRenderer.invoke('symbolIndex:getFileSymbols', repoPath, filePath),
        getDirtyFiles:    (repoPath)               => ipcRenderer.invoke('symbolIndex:getDirtyFiles', repoPath),
        reindexFile:      (repoPath, filePath)     => ipcRenderer.invoke('symbolIndex:reindexFile', repoPath, filePath),
        getFileDeps:      (repoPath, filePath, mode) => ipcRenderer.invoke('symbolIndex:getFileDeps', repoPath, filePath, mode),
        proxyIndexFile:   (repoPath, filePath)     => ipcRenderer.invoke('symbolIndex:proxyIndexFile', repoPath, filePath),
        proxySearch:      (query, limit)            => ipcRenderer.invoke('symbolIndex:proxySearch', query, limit),
        proxyGetSymbols:  (filePath)                => ipcRenderer.invoke('symbolIndex:proxyGetSymbols', filePath),
        onProgress:       (callback) => {
            ipcRenderer.removeAllListeners('symbolIndex:progress');
            ipcRenderer.on('symbolIndex:progress', (_, data) => callback(data));
        },
        onError:          (callback) => {
            ipcRenderer.removeAllListeners('symbolIndex:error');
            ipcRenderer.on('symbolIndex:error', (_, msg) => callback(msg));
        },
        onDirtyChanged:   (callback) => {
            ipcRenderer.removeAllListeners('symbolIndex:dirtyChanged');
            ipcRenderer.on('symbolIndex:dirtyChanged', (_, count) => callback(count));
        },
    },
};

const canvasBridge = {
    canvas: {
        listBoards:   (repoPath)             => ipcRenderer.invoke('canvas:listBoards', repoPath),
        createBoard:  (repoPath, name, data) => ipcRenderer.invoke('canvas:createBoard', repoPath, name, data),
        saveBoard:    (boardId, data)        => ipcRenderer.invoke('canvas:saveBoard', boardId, data),
        loadBoard:    (boardId)              => ipcRenderer.invoke('canvas:loadBoard', boardId),
        deleteBoard:  (boardId)              => ipcRenderer.invoke('canvas:deleteBoard', boardId),
        renameBoard:  (boardId, name)        => ipcRenderer.invoke('canvas:renameBoard', boardId, name),
    },
};

const fileseederBridge = {
    fileSeeder: {
        preview: (basePath, relPaths) =>
            ipcRenderer.invoke('fileseeder:preview', basePath, relPaths),

        seed: (basePath, relPaths) =>
            ipcRenderer.invoke('fileseeder:seed', basePath, relPaths),

        previewContent: (basePath, entries) =>
            ipcRenderer.invoke('fileseeder:previewContent', basePath, entries),

        seedContent: (basePath, entries) =>
            ipcRenderer.invoke('fileseeder:seedContent', basePath, entries),

        getPatchedPreview: (basePath, resolved, allEntries) =>
            ipcRenderer.invoke('fileseeder:getPatchedPreview', basePath, resolved, allEntries),

        getAiRule: () =>
            ipcRenderer.invoke('fileseeder:getAiRule'),

        flowApply: (basePath, entries, meta) =>
            ipcRenderer.invoke('fileseeder:applyContent', basePath, entries, meta),

        flowPreviewDelete: (basePath, relPaths) =>
            ipcRenderer.invoke('flow:previewDelete', basePath, relPaths),

        flowHistoryList: (basePath) =>
            ipcRenderer.invoke('flow:historyList', basePath),

        flowHistoryGet: (basePath, id) =>
            ipcRenderer.invoke('flow:historyGet', basePath, id),

        flowHistoryRevert: (basePath, id, opts) =>
            ipcRenderer.invoke('flow:historyRevert', basePath, id, opts),

        flowHistoryClear: (basePath) =>
            ipcRenderer.invoke('flow:historyClear', basePath),
    },
};

const locBridge = {
    scan: (options) => ipcRenderer.invoke('loc:scan', options),
    openFile: (filePath) => ipcRenderer.invoke('loc:openFile', filePath),
};

const dbInspectorBridge = {
    dbInspector: {
        testConnection:  (conn)          => ipcRenderer.invoke('dbInspector:testConnection', conn),
        scan:            (conn)          => ipcRenderer.invoke('dbInspector:scan', conn),
        refreshSnapshot: (snapshotId)    => ipcRenderer.invoke('dbInspector:refreshSnapshot', snapshotId),
        listConnections: ()              => ipcRenderer.invoke('dbInspector:listConnections'),
        saveConnection:  (conn)          => ipcRenderer.invoke('dbInspector:saveConnection', conn),
        deleteConnection: (id)           => ipcRenderer.invoke('dbInspector:deleteConnection', id),
        getSnapshots:    (connectionId)  => ipcRenderer.invoke('dbInspector:getSnapshots', connectionId),
        getGraphData:    (snapshotId)    => ipcRenderer.invoke('dbInspector:getGraphData', snapshotId),
        getTableDetails: (snapshotId, tableName) => ipcRenderer.invoke('dbInspector:getTableDetails', snapshotId, tableName),
        executeQuery:    ({ snapshotId, query }) => ipcRenderer.invoke('dbInspector:executeQuery', { snapshotId, query }),
        gatherTables:    (payload)       => ipcRenderer.invoke('dbInspector:gatherTables', payload),
        encrypt:         (text)          => ipcRenderer.invoke('dbInspector:encrypt', text),
        decrypt:         (encrypted)     => ipcRenderer.invoke('dbInspector:decrypt', encrypted),
        listSeeds:       (snapshotId)    => ipcRenderer.invoke('dbInspector:listSeeds', snapshotId),
        saveSeed:        (data)          => ipcRenderer.invoke('dbInspector:saveSeed', data),
        deleteSeed:      (id)            => ipcRenderer.invoke('dbInspector:deleteSeed', id),
        exportPdf:       (snapshotId)    => ipcRenderer.invoke('dbInspector:exportPdf', snapshotId),
    },
};

const portManagerBridge = {
    portManagerList: () => ipcRenderer.invoke('port-manager:list'),
    portManagerKill: (pid) => ipcRenderer.invoke('port-manager:kill', { pid }),
};

const terminalBridge = {
    terminalSpawn:  (options) => ipcRenderer.invoke('terminal:spawn', options),
    terminalWrite:  (payload) => ipcRenderer.invoke('terminal:write', payload),
    terminalResize: (payload) => ipcRenderer.invoke('terminal:resize', payload),
    terminalKill:   (id)      => ipcRenderer.invoke('terminal:kill', id),
    terminalListShells: ()    => ipcRenderer.invoke('terminal:listShells'),
    terminalHasRunningInRepo: (repoPath) => ipcRenderer.invoke('terminal:hasRunningInRepo', repoPath),
    onTerminalData: (callback) => {
        ipcRenderer.on('terminal:data', (_, payload) => callback(payload));
    },
    onTerminalExit: (callback) => {
        ipcRenderer.on('terminal:exit', (_, payload) => callback(payload));
    },
    onTerminalReady: (callback) => {
        ipcRenderer.on('terminal:ready', (_, payload) => callback(payload));
    },
};

const errorCopBridge = {
    getErrors:         (opts)      => ipcRenderer.invoke('error-cop:getErrors', opts),
    getSessionErrors:  (sessionId) => ipcRenderer.invoke('error-cop:getSessionErrors', sessionId),
    getTimeline:       (opts)      => ipcRenderer.invoke('error-cop:getTimeline', opts),
    getSessions:       (limit)     => ipcRenderer.invoke('error-cop:getSessions', limit),
    getSession:        (id)        => ipcRenderer.invoke('error-cop:getSession', id),
    markRead:          ()          => ipcRenderer.invoke('error-cop:markRead'),
    getUnreadCount:    ()          => ipcRenderer.invoke('error-cop:getUnreadCount'),
    getBrowserServers: (sessionId) => ipcRenderer.invoke('error-cop:getBrowserServers', sessionId),
    getAllBrowserServers: () => ipcRenderer.invoke('error-cop:getAllBrowserServers'),
    getSessionOccurrences: (sessionId) => ipcRenderer.invoke('error-cop:getSessionOccurrences', sessionId),
    browserAttach: (opts) => ipcRenderer.invoke('error-cop:browserAttach', opts),
    browserDetach: (port) => ipcRenderer.invoke('error-cop:browserDetach', port),
    browserDetachAll: () => ipcRenderer.invoke('error-cop:browserDetachAll'),
    getAttachedBrowsers: () => ipcRenderer.invoke('error-cop:getAttachedBrowsers'),
    deleteSessions: (ids) => ipcRenderer.invoke('error-cop:deleteSessions', ids),
    startServer: () => ipcRenderer.invoke('error-cop:startServer'),
    stopServer: () => ipcRenderer.invoke('error-cop:stopServer'),
    getServerStatus: () => ipcRenderer.invoke('error-cop:serverStatus'),
    generateCheatsheet: (repoPath) => ipcRenderer.invoke('error-cop:generateCheatsheet', repoPath),
    commandRun: (opts) => ipcRenderer.invoke('error-cop:commandRun', opts),
    commandStop: (id) => ipcRenderer.invoke('error-cop:commandStop', id),
    commandList: () => ipcRenderer.invoke('error-cop:commandList'),
    commandGetStatus: (id) => ipcRenderer.invoke('error-cop:commandGetStatus', id),
    commandGetOutput: (opts) => ipcRenderer.invoke('error-cop:commandGetOutput', opts),
    urlList: () => ipcRenderer.invoke('error-cop:urlList'),
    urlHealthCheck: (port) => ipcRenderer.invoke('error-cop:urlHealthCheck', port),
    urlFetchTest: (port) => ipcRenderer.invoke('error-cop:urlFetchTest', port),
    urlWaitForReady: (opts) => ipcRenderer.invoke('error-cop:urlWaitForReady', opts),
    onNewError: (callback) => {
        ipcRenderer.removeAllListeners('error-cop:new-error');
        ipcRenderer.on('error-cop:new-error', (_, payload) => callback(payload));
    },
    onUnreadCount: (callback) => {
        ipcRenderer.removeAllListeners('error-cop:unread-count');
        ipcRenderer.on('error-cop:unread-count', (_, payload) => callback(payload));
    },
    onTimelineEvent: (callback) => {
        ipcRenderer.removeAllListeners('error-cop:timeline-event');
        ipcRenderer.on('error-cop:timeline-event', (_, payload) => callback(payload));
    },
};

const watcherBridge = {
    query:            (opts)              => ipcRenderer.invoke('watcher:query', opts),
    timeline:         (sessionId, limit)  => ipcRenderer.invoke('watcher:timeline', sessionId, limit),
    summary:          (sessionId)         => ipcRenderer.invoke('watcher:summary', sessionId),
    sessions:         ()                  => ipcRenderer.invoke('watcher:sessions'),
    snapshot:         (sessionId)         => ipcRenderer.invoke('watcher:snapshot', sessionId),
    health:           ()                  => ipcRenderer.invoke('watcher:health'),
    runCommand:       (opts)              => ipcRenderer.invoke('watcher:runCommand', opts),
    stopCommand:      (runnerId)          => ipcRenderer.invoke('watcher:stopCommand', runnerId),
    commandStatus:    (runnerId)          => ipcRenderer.invoke('watcher:commandStatus', runnerId),
    commandOutput:    (opts)              => ipcRenderer.invoke('watcher:commandOutput', opts),
    commandList:      ()                  => ipcRenderer.invoke('watcher:commandList'),
    urlRegister:      (opts)              => ipcRenderer.invoke('watcher:urlRegister', opts),
    urlUnregister:    (port)              => ipcRenderer.invoke('watcher:urlUnregister', port),
    urlList:          ()                  => ipcRenderer.invoke('watcher:urlList'),
    urlHealthHistory: (opts)              => ipcRenderer.invoke('watcher:urlHealthHistory', opts),
};

// ── Window controls ──
const windowControls = {
    minimize: () => ipcRenderer.send('window:minimize'),
    maximize: () => ipcRenderer.send('window:maximize'),
    close:    () => ipcRenderer.send('window:close'),
    onMaximizeChanged: (callback) => {
        ipcRenderer.removeAllListeners('window:maximize-changed');
        ipcRenderer.on('window:maximize-changed', (_event, maximized) => callback(maximized));
    },
};

const teamActivityBridge = {
  teamActivityLog: (repoPath, force) => ipcRenderer.invoke('team-activity:log', { repoPath, force: !!force }),
  teamActivityDiff: (repoPath, hash, filePath) => ipcRenderer.invoke('team-activity:diff', { repoPath, hash, filePath }),
  teamActivityFileAtCommit: (repoPath, hash, filePath) => ipcRenderer.invoke('team-activity:file-at-commit', { repoPath, hash, filePath }),
  teamActivityCommitFiles: (repoPath, hash) => ipcRenderer.invoke('team-activity:commit-files', { repoPath, hash }),
  teamActivityExportHtml: (repoPath) => ipcRenderer.invoke('team-activity:export-html', { repoPath }),
  teamActivityExportPdf: (repoPath) => ipcRenderer.invoke('team-activity:export-pdf', { repoPath }),
};
contextBridge.exposeInMainWorld('openWithAPI', {
  take: () => ipcRenderer.invoke('openWith:take'),
  onFiles: (callback) => {
    ipcRenderer.removeAllListeners('openWith:files');
    ipcRenderer.on('openWith:files', (_event, files) => callback(files));
  },
  status: () => ipcRenderer.invoke('openWith:status'),
  register: () => ipcRenderer.invoke('openWith:register'),
  unregister: () => ipcRenderer.invoke('openWith:unregister'),
});

contextBridge.exposeInMainWorld('ideBrowserAPI', {
  emulate: (payload) => ipcRenderer.invoke('ideBrowser:emulate', payload),
});


const blueprintBridge = {
  blueprint: {
    getCategories:    ()                 => ipcRenderer.invoke('blueprint:getCategories'),
    createCategory:   (name, type)       => ipcRenderer.invoke('blueprint:createCategory', { name, type }),
    renameCategory:   (id, name)         => ipcRenderer.invoke('blueprint:renameCategory', { id, name }),
    deleteCategory:   (id)               => ipcRenderer.invoke('blueprint:deleteCategory', { id }),
    getByCategory:    (categoryId)       => ipcRenderer.invoke('blueprint:getByCategory', { categoryId }),
    getOne:           (id)               => ipcRenderer.invoke('blueprint:getOne', { id }),
    create:           (data)             => ipcRenderer.invoke('blueprint:create', data),
    update:           (data)             => ipcRenderer.invoke('blueprint:update', data),
    delete:           (id)               => ipcRenderer.invoke('blueprint:delete', { id }),
    search:           (query)            => ipcRenderer.invoke('blueprint:search', { query }),
    seed:             ()                 => ipcRenderer.invoke('blueprint:seed'),
  },
  kit: {
    getByCategory:    (categoryId)       => ipcRenderer.invoke('kit:getByCategory', { categoryId }),
    create:           (data)             => ipcRenderer.invoke('kit:create', data),
    update:           (data)             => ipcRenderer.invoke('kit:update', data),
    delete:           (id)               => ipcRenderer.invoke('kit:delete', { id }),
    reorder:          (data)             => ipcRenderer.invoke('kit:reorder', data),
    getTypes:         ()                 => ipcRenderer.invoke('kit:getTypes'),
  },
  motherbox: {
    get:              ()                 => ipcRenderer.invoke('motherbox:get'),
    saveItem:         (data)             => ipcRenderer.invoke('motherbox:saveItem', data),
    deleteItem:       (data)             => ipcRenderer.invoke('motherbox:deleteItem', data),
  },
};

const profileBridge = {
  profile: {
    getAll:       (opts)         => ipcRenderer.invoke('profile:getAll', opts),
    get:          ()             => ipcRenderer.invoke('profile:get'),
    update:       (data)         => ipcRenderer.invoke('profile:update', data),
    getHeatmap:   (year)         => ipcRenderer.invoke('profile:getHeatmap', { year }),
    getStats:     (range)        => ipcRenderer.invoke('profile:getStats', { range }),
    getDonutData: (range)        => ipcRenderer.invoke('profile:getDonutData', { range }),
    getHistory:   (page, repo)   => ipcRenderer.invoke('profile:getHistory', { page, repoPath: repo }),
    getDayDetail: (date)         => ipcRenderer.invoke('profile:getDayDetail', { date }),
    getDayCommits:(date, repoPath) => ipcRenderer.invoke('profile:getDayCommits', { date, repoPath }),
    fileDiff:     (filePath, repoPath, commitHash) => ipcRenderer.invoke('profile:fileDiff', { filePath, repoPath, commitHash }),
    getOverview:  (opts)         => ipcRenderer.invoke('profile:getOverview', opts),
    getHours:     (days)         => ipcRenderer.invoke('wakatime:range', { days }),
    resetStats:   ()             => ipcRenderer.invoke('profile:resetStats'),
    initWatcher:  ()             => ipcRenderer.invoke('profile:initWatcher'),
    stopWatcher:  ()             => ipcRenderer.invoke('profile:stopWatcher'),
    getAvatar:    ()             => ipcRenderer.invoke('profile:getAvatar'),
    uploadAvatar: (dataUrl)      => ipcRenderer.invoke('profile:uploadAvatar', { dataUrl }),
    onDataChanged: (callback) => {
      ipcRenderer.removeAllListeners('profile:dataChanged');
      ipcRenderer.on('profile:dataChanged', () => callback());
    },
  },
};

const docignoreManagerBridge = {
    getGlobalDocignore: () => ipcRenderer.invoke('docignore:get-global'),
    setGlobalDocignore: (payload) => ipcRenderer.invoke('docignore:set-global', payload),
    getRepoDocignore: (payload) => ipcRenderer.invoke('docignore:get-repo', payload),
    setRepoDocignore: (payload) => ipcRenderer.invoke('docignore:set-repo', payload),
    clearDocignoreCache: (repoPath) => ipcRenderer.invoke('docignore:clear-cache', repoPath),
};

// Docker bridge (separate API, not under electronAPI)
// Branch Manager bridge (flat methods on electronAPI)
const branchBridge = {
    gitBranches:          (repoPath) =>
      ipcRenderer.invoke('git:branches', { repoPath }),
    gitCreateBranch:      (repoPath, name, fromBranch) =>
      ipcRenderer.invoke('git:createBranch', { repoPath, name, fromBranch }),
    gitSwitchBranch:      (repoPath, name) =>
      ipcRenderer.invoke('git:switchBranch', { repoPath, name }),
    gitDeleteBranch:      (repoPath, name, force) =>
      ipcRenderer.invoke('git:deleteBranch', { repoPath, name, force }),
    gitDeleteRemoteBranch:(repoPath, remote, name) =>
      ipcRenderer.invoke('git:deleteRemoteBranch', { repoPath, remote, name }),
    gitPushBranch:        (repoPath, name, remote) =>
      ipcRenderer.invoke('git:pushBranch', { repoPath, name, remote }),
    gitPullBranch:        (repoPath, name, remote) =>
      ipcRenderer.invoke('git:pullBranch', { repoPath, name, remote }),
    gitFetchRemote:       (repoPath, remote) =>
      ipcRenderer.invoke('git:fetchRemote', { repoPath, remote }),
    gitMergeBranch:       (repoPath, from, into) =>
      ipcRenderer.invoke('git:mergeBranch', { repoPath, from, into }),
    gitMergeBranchDiff:   (repoPath, filePath) =>
      ipcRenderer.invoke('git:mergeBranchDiff', { repoPath, filePath }),
    gitBranchFileDiff:    (repoPath, source, target, filePath) =>
      ipcRenderer.invoke('git:branchFileDiff', { repoPath, source, target, filePath }),
    gitDiffBranches:      (repoPath, source, target) =>
      ipcRenderer.invoke('git:diffBranches', { repoPath, source, target }),
    gitGetConflictDiff:   (repoPath, filePath) =>
      ipcRenderer.invoke('git:getConflictDiff', { repoPath, filePath }),
    gitAcceptIncoming:    (repoPath, files) =>
      ipcRenderer.invoke('git:acceptIncoming', { repoPath, files }),
    gitAcceptCurrent:     (repoPath, files) =>
      ipcRenderer.invoke('git:acceptCurrent', { repoPath, files }),
    gitMarkResolved:      (repoPath, filePath) =>
      ipcRenderer.invoke('git:markResolved', { repoPath, filePath }),
    gitCompleteMerge:     (repoPath, message) =>
      ipcRenderer.invoke('git:completeMerge', { repoPath, message }),
    gitBranchGraph:       (repoPath, branch, page) =>
      ipcRenderer.invoke('git:branchGraph', { repoPath, branch, page }),
    gitCommitDetail:       (repoPath, hash) =>
      ipcRenderer.invoke('git:commitDetail', { repoPath, hash }),
    gitCommitFileDiff:     (repoPath, hash, filePath) =>
      ipcRenderer.invoke('git:commitFileDiff', { repoPath, hash, filePath }),
    gitInspectBranches:    (repoPath) =>
      ipcRenderer.invoke('git:inspectBranches', { repoPath }),
    gitInspectCommits:     (repoPath, branch, page, pageSize) =>
      ipcRenderer.invoke('git:inspectCommits', { repoPath, branch, page, pageSize }),
    gitInspectFiles:       (repoPath, hash) =>
      ipcRenderer.invoke('git:inspectFiles', { repoPath, hash }),
    gitInspectFile:        (repoPath, hash, filePath) =>
      ipcRenderer.invoke('git:inspectFile', { repoPath, hash, filePath }),
    gitInspectDiff:        (repoPath, hash, filePath) =>
      ipcRenderer.invoke('git:inspectDiff', { repoPath, hash, filePath }),
};

const shortcutBridge = {
  shortcutGetConfig: (repoPath) => ipcRenderer.invoke('shortcut:getConfig', repoPath),
  shortcutSetConfig: (payload) => ipcRenderer.invoke('shortcut:setConfig', payload),
};

const harnessBridge = {
  harnessRun: (config) => ipcRenderer.invoke('harness:run', config),
  harnessCheckStatus: () => ipcRenderer.invoke('harness:checkStatus'),
  harnessPrewarm: () => ipcRenderer.invoke('harness:prewarm'),
  harnessPrewarmStop: () => ipcRenderer.invoke('harness:prewarmStop'),
  onHarnessEvent: (callback) => {
    ipcRenderer.removeAllListeners('harness:event');
    ipcRenderer.on('harness:event', (_, data) => callback(data));
  },
  removeHarnessListeners: () => {
    ipcRenderer.removeAllListeners('harness:event');
  },
};

const dockerBridge = {
    ping:            ()             => ipcRenderer.invoke('docker:ping'),
    listContainers:  ()             => ipcRenderer.invoke('docker:listContainers'),
    startContainer:  (id)           => ipcRenderer.invoke('docker:startContainer', id),
    stopContainer:   (id)           => ipcRenderer.invoke('docker:stopContainer', id),
    restartContainer:(id)           => ipcRenderer.invoke('docker:restartContainer', id),
    removeContainer: (id)           => ipcRenderer.invoke('docker:removeContainer', id),
    listImages:      ()             => ipcRenderer.invoke('docker:listImages'),
    removeImage:     (id)           => ipcRenderer.invoke('docker:removeImage', id),
    getStats:        (id)           => ipcRenderer.invoke('docker:getStats', id),
    getLogs:         (id, tail)     => ipcRenderer.invoke('docker:getLogs', id, tail),
};

const envBridge = {
    listFiles:           (repoPath)              => ipcRenderer.invoke('env:listFiles', { repoPath }),
    listFilesByPattern:  (repoPath, pattern)     => ipcRenderer.invoke('env:listFilesByPattern', { repoPath, pattern }),
    readFile:            (repoPath, fileName)    => ipcRenderer.invoke('env:readFile', { repoPath, fileName }),
    saveFile:            (repoPath, fileName, entries) => ipcRenderer.invoke('env:saveFile', { repoPath, fileName, entries }),
    createFile:          (repoPath, fileName)    => ipcRenderer.invoke('env:createFile', { repoPath, fileName }),
    deleteFile:          (repoPath, fileName)    => ipcRenderer.invoke('env:deleteFile', { repoPath, fileName }),
};

const codebaseManagerBridge = {
    renameFile: (filePath, newName) => ipcRenderer.invoke('cm:renameFile', { filePath, newName }),
    deleteFile: (filePath)          => ipcRenderer.invoke('cm:deleteFile',  { filePath }),
    moveFile:   (sourcePath, targetDir) => ipcRenderer.invoke('cm:moveFile', { sourcePath, targetDir }),
    createFiles: (parentPath, fileNames) => ipcRenderer.invoke('cm:createFiles', { parentPath, fileNames }),
    createFolder: (parentPath, folderName) => ipcRenderer.invoke('cm:createFolder', { parentPath, folderName }),
    pickFiles: () => ipcRenderer.invoke('cm:pickFiles'),
    importFiles: (targetDir, sources) => ipcRenderer.invoke('cm:importFiles', { targetDir, sources }),
};

const imageBridge = {
    image: {
        pickFiles:      ()              => ipcRenderer.invoke('image:pickFiles'),
        pickOutputFolder: ()            => ipcRenderer.invoke('image:pickOutputFolder'),
        getMetadata:    (payload)       => ipcRenderer.invoke('image:getMetadata', payload),
        convert:        (payload)       => ipcRenderer.invoke('image:convert', payload),
        ocr:            (payload)       => ipcRenderer.invoke('image:ocr', payload),
        revealFile:     (payload)       => ipcRenderer.invoke('image:revealFile', payload),
        onConvertProgress: (callback) => {
            ipcRenderer.removeAllListeners('image:convertProgress');
            ipcRenderer.on('image:convertProgress', (_event, data) => callback(data));
        },
        onOcrProgress: (callback) => {
            ipcRenderer.removeAllListeners('image:ocrProgress');
            ipcRenderer.on('image:ocrProgress', (_event, data) => callback(data));
        },
    },
};

const videoBridge = {
    video: {
        pickFile:       ()              => ipcRenderer.invoke('video:pickFile'),
        pickOutputFolder: ()            => ipcRenderer.invoke('video:pickOutputFolder'),
        getMetadata:    (payload)       => ipcRenderer.invoke('video:getMetadata', payload),
        compress:       (payload)       => ipcRenderer.invoke('video:compress', payload),
        revealFile:     (payload)       => ipcRenderer.invoke('video:revealFile', payload),
        onProgress:     (callback) => {
            ipcRenderer.removeAllListeners('video:progress');
            ipcRenderer.on('video:progress', (_event, data) => callback(data));
        },
        gif:            (payload)       => ipcRenderer.invoke('video:gif', payload),
        onGifProgress:  (callback) => {
            ipcRenderer.removeAllListeners('video:gifProgress');
            ipcRenderer.on('video:gifProgress', (_event, data) => callback(data));
        },
        render:         (payload)       => ipcRenderer.invoke('video:render', payload),
        onRenderProgress: (callback) => {
            ipcRenderer.removeAllListeners('video:renderProgress');
            ipcRenderer.on('video:renderProgress', (_event, data) => callback(data));
        },
        preview:        (payload)       => ipcRenderer.invoke('video:preview', payload),
        onPreviewProgress: (callback) => {
            ipcRenderer.removeAllListeners('video:previewProgress');
            ipcRenderer.on('video:previewProgress', (_event, data) => callback(data));
        },
    },
};

const gmailBridge = {
    gmail: {
        addAccount:         ()                 => ipcRenderer.invoke('gmail:addAccount'),
        reAuthAccount:      (payload)          => ipcRenderer.invoke('gmail:reAuthAccount', payload),
        removeAccount:      (payload)          => ipcRenderer.invoke('gmail:removeAccount', payload),
        listAccounts:       ()                 => ipcRenderer.invoke('gmail:listAccounts'),
        fetchMessages:      (payload)          => ipcRenderer.invoke('gmail:fetchMessages', payload),
        fetchInbox:         (payload)          => ipcRenderer.invoke('gmail:fetchInbox', payload),
        fetchAll:           ()                 => ipcRenderer.invoke('gmail:fetchAll'),
        fetchMessageBody:   (payload)          => ipcRenderer.invoke('gmail:fetchMessageBody', payload),
        markRead:           (payload)          => ipcRenderer.invoke('gmail:markRead', payload),
        startPolling:       ()                 => ipcRenderer.invoke('gmail:startPolling'),
        stopPolling:        ()                 => ipcRenderer.invoke('gmail:stopPolling'),
        checkNow:           ()                 => ipcRenderer.invoke('gmail:checkNow'),
        onPollResult:       (callback) => {
            ipcRenderer.removeAllListeners('gmail:pollResult');
            ipcRenderer.on('gmail:pollResult', (_event, data) => callback(data));
        },
        onAccountsChanged:  (callback) => {
            ipcRenderer.removeAllListeners('gmail:accountsChanged');
            ipcRenderer.on('gmail:accountsChanged', (_event, data) => callback(data));
        },
        getIgnoredSenders:      (payload)         => ipcRenderer.invoke('gmail:getIgnoredSenders', payload),
        addIgnoredSender:       (payload)         => ipcRenderer.invoke('gmail:addIgnoredSender', payload),
        removeIgnoredSender:    (payload)         => ipcRenderer.invoke('gmail:removeIgnoredSender', payload),
    },
};

const githubBridge = {
  github: {
    loadTree: (payload) => ipcRenderer.invoke('github:loadTree', payload),
    generateBundle: (payload) => ipcRenderer.invoke('github:generateBundle', payload),
    onBundleProgress: (callback) => {
      ipcRenderer.removeAllListeners('github:bundleProgress');
      ipcRenderer.on('github:bundleProgress', (_, data) => callback(data));
    },
    removeBundleProgress: () => ipcRenderer.removeAllListeners('github:bundleProgress'),
    saveTree: (data) => ipcRenderer.invoke('github:saveTree', data),
    listSaved: () => ipcRenderer.invoke('github:listSaved'),
    loadSaved: (repoUrl) => ipcRenderer.invoke('github:loadSaved', repoUrl),
    deleteSaved: (repoUrl) => ipcRenderer.invoke('github:deleteSaved', repoUrl),
    listRepos: (payload) => ipcRenderer.invoke('github:listRepos', payload),
    getCommitCounts: (payload) => ipcRenderer.invoke('github:getCommitCounts', payload),
    openUrl: (url) => ipcRenderer.invoke('shell:openExternal', url),
  },
};
contextBridge.exposeInMainWorld('perfOptAPI', {
  kill:        (pids)     => ipcRenderer.invoke('perf:kill', { pids }),
  killWaka:    ()         => ipcRenderer.invoke('perf:killWaka'),
  getSettings: ()         => ipcRenderer.invoke('perf:getSettings'),
  setSettings: (settings) => ipcRenderer.invoke('perf:setSettings', settings),
});

contextBridge.exposeInMainWorld('wakaCtxAPI', {
  context: (payload) => ipcRenderer.invoke('wakatime:context', payload),
});

contextBridge.exposeInMainWorld('wakaAPI', {
  status:    ()        => ipcRenderer.invoke('wakatime:status'),
  install:   ()        => ipcRenderer.invoke('wakatime:install'),
  setKey:    (key)     => ipcRenderer.invoke('wakatime:setKey', { key }),
  heartbeat: (payload) => ipcRenderer.invoke('wakatime:heartbeat', payload),
  today:     ()        => ipcRenderer.invoke('wakatime:today'),
});

contextBridge.exposeInMainWorld('gitAuthAPI', {
  loginStart:  ()         => ipcRenderer.invoke('gitAccounts:loginStart'),
  loginCancel: ()         => ipcRenderer.invoke('gitAccounts:loginCancel'),
  setClientId: (clientId) => ipcRenderer.invoke('gitAccounts:setClientId', { clientId }),
  onLoginResult: (callback) => {
    ipcRenderer.removeAllListeners('gitAccounts:loginResult');
    ipcRenderer.on('gitAccounts:loginResult', (_, data) => callback(data));
  },
});

contextBridge.exposeInMainWorld('gitAccountsAPI', {
  list:   (repoPath)     => ipcRenderer.invoke('gitAccounts:list', { repoPath }),
  add:    (payload)      => ipcRenderer.invoke('gitAccounts:add', payload),
  remove: (id)           => ipcRenderer.invoke('gitAccounts:remove', { id }),
  switch: (repoPath, id) => ipcRenderer.invoke('gitAccounts:switch', { repoPath, id }),
});

const automationBridge = {
  automation: {
    list:     ()                               => ipcRenderer.invoke('automation:list'),
    load:     (payload)                        => ipcRenderer.invoke('automation:load', payload),
    save:     (payload)                        => ipcRenderer.invoke('automation:save', payload),
    delete:   (payload)                        => ipcRenderer.invoke('automation:delete', payload),
    rename:   (payload)                        => ipcRenderer.invoke('automation:rename', payload),
  },
};

const automationTicketsBridge = {
  automationTickets: {
    list: (filter) => ipcRenderer.invoke('automationTickets:list', filter),
    getAccounts: () => ipcRenderer.invoke('automationTickets:getAccounts'),
    getRepos: () => ipcRenderer.invoke('automationTickets:getRepos'),
    create: (ticket) => ipcRenderer.invoke('automationTickets:create', ticket),
    cancel: (ticketId) => ipcRenderer.invoke('automationTickets:cancel', ticketId),
    delete: (ticketId) => ipcRenderer.invoke('automationTickets:delete', ticketId),
    markReviewed: (ticketId) => ipcRenderer.invoke('automationTickets:markReviewed', ticketId),
    sendFollowup: (ticketId, text, images) => ipcRenderer.invoke('automationTickets:sendFollowup', { ticketId, text, images }),
    retryPrompt: (ticketId) => ipcRenderer.invoke('automationTickets:retryPrompt', ticketId),
    revert: (ticketId, options) => ipcRenderer.invoke('automationTickets:revert', { ticketId, options }),
    openFlowTool: (repoPath, historyId) => ipcRenderer.invoke('automationTickets:openFlowTool', { repoPath, historyId }),
    getPrompts: () => ipcRenderer.invoke('automationPrompts:list'),
    savePrompt: (id, template) => ipcRenderer.invoke('automationPrompts:save', { id, template }),
    resetPrompt: (id) => ipcRenderer.invoke('automationPrompts:reset', { id }),
    onTicket: (callback) => {
      ipcRenderer.removeAllListeners('automation:ticket');
      ipcRenderer.on('automation:ticket', (_event, ticket) => callback(ticket));
    },
    onOpenFlowTool: (callback) => {
      ipcRenderer.removeAllListeners('automation:openFlowTool');
      ipcRenderer.on('automation:openFlowTool', (_event, payload) => callback(payload));
    },
    onFocusTicket: (callback) => {
      ipcRenderer.removeAllListeners('automation:focus-ticket');
      ipcRenderer.on('automation:focus-ticket', (_event, ticketId) => callback(ticketId));
    },
  },
};

const opencodeBridge = {
  discover:           ()                            => ipcRenderer.invoke('opencode:discover'),
  listConversations:  (repoPath)                    => ipcRenderer.invoke('opencode:listConversations', { repoPath }),
  getConversation:    (convId)                      => ipcRenderer.invoke('opencode:getConversation', { convId }),
  run:                (repoPath, message, files, continueConv, sessionId, mode) => ipcRenderer.invoke('opencode:run', { repoPath, message, files, continueConv, sessionId, mode }),
  stop:               ()                            => ipcRenderer.invoke('opencode:stop'),
  isRunning:          ()                            => ipcRenderer.invoke('opencode:isRunning'),
  listRepos:          ()                            => ipcRenderer.invoke('opencode:listRepos'),
  deleteConversation: (convId)                      => ipcRenderer.invoke('opencode:deleteConversation', { convId }),
  selectFile:         ()                            => ipcRenderer.invoke('opencode:selectFile'),
  onStream:           (callback) => {
    ipcRenderer.removeAllListeners('opencode:stream');
    ipcRenderer.on('opencode:stream', (_, data) => callback(data));
  },
  onDone:             (callback) => {
    ipcRenderer.removeAllListeners('opencode:done');
    ipcRenderer.on('opencode:done', (_, data) => callback(data));
  },
  removeStreamListeners: () => {
    ipcRenderer.removeAllListeners('opencode:stream');
    ipcRenderer.removeAllListeners('opencode:done');
  },
  // Terminal (PTY) methods
  termSpawn:          (opts)                        => ipcRenderer.invoke('opencode:termSpawn', opts),
  termWrite:          (payload)                     => ipcRenderer.invoke('opencode:termWrite', payload),
  termResize:         (payload)                     => ipcRenderer.invoke('opencode:termResize', payload),
  termKill:           (id)                          => ipcRenderer.invoke('opencode:termKill', id),
  setNotifyEnabled:   (enabled)                     => ipcRenderer.invoke('opencode:setNotifyEnabled', enabled),
  onTermData:         (callback) => {
    ipcRenderer.removeAllListeners('opencode:termData');
    ipcRenderer.on('opencode:termData', (_, data) => callback(data));
  },
  onTermExited:       (callback) => {
    ipcRenderer.removeAllListeners('opencode:termExited');
    ipcRenderer.on('opencode:termExited', (_, data) => callback(data));
  },
  onTermActivated:    (callback) => {
    ipcRenderer.removeAllListeners('opencode:termActivated');
    ipcRenderer.on('opencode:termActivated', (_, data) => callback(data));
  },
};

const geminiBridge = {
  discover:           ()                            => ipcRenderer.invoke('gemini:discover'),
  listConversations:  (repoPath)                    => ipcRenderer.invoke('gemini:listConversations', { repoPath }),
};

const researcherBridge = {
  createBrowserView: (url, layout, accountId) => ipcRenderer.invoke('researcher:createBrowserView', { url, layout, accountId }),
  resizeBrowserView: (layout) => ipcRenderer.invoke('researcher:resizeBrowserView', { layout }),
  destroyBrowserView: () => ipcRenderer.invoke('researcher:destroyBrowserView'),
  navigate: (url) => ipcRenderer.invoke('researcher:navigate', { url }),
  hideBrowserView: () => ipcRenderer.invoke('researcher:hideBrowserView'),
  showBrowserView: () => ipcRenderer.invoke('researcher:showBrowserView'),
  tabs: (payload) => ipcRenderer.invoke('researcher:tabs', payload),
  instances: () => ipcRenderer.invoke('researcher:instances'),
  onTabs: (callback) => {
    ipcRenderer.removeAllListeners('researcher:tabsChanged');
    ipcRenderer.on('researcher:tabsChanged', (_event, data) => callback(data));
  },
  readClipboard: async () => JSON.parse(await ipcRenderer.invoke('researcherAssist:readClipboard')),
  writeClipboard: async (text) => JSON.parse(await ipcRenderer.invoke('researcherAssist:writeClipboard', text)),
  tempFile: async (name) => JSON.parse(await ipcRenderer.invoke('researcherAssist:tempFile', name)),
  askQuestion: async (ticketId, text, images) => JSON.parse(await ipcRenderer.invoke('researcherAssist:askQuestion', { ticketId, text, images })),
};

const projectInspectorBridge = {
  inspect:          (repoPath) => ipcRenderer.invoke('projectInspector:inspect', repoPath),
  get:              (repoPath) => ipcRenderer.invoke('projectInspector:get', repoPath),
  list:             ()         => ipcRenderer.invoke('projectInspector:list'),
  delete:           (repoPath) => ipcRenderer.invoke('projectInspector:delete', repoPath),
  scanApi:          (repoPath) => ipcRenderer.invoke('projectInspector:scanApi', repoPath),
  getApiEndpoints:  (repoPath) => ipcRenderer.invoke('projectInspector:getApiEndpoints', repoPath),
};

const ecoBridge = {
  feed:     (type, cursor) => ipcRenderer.invoke('eco:feed', type, cursor),
  clear:    (type)         => ipcRenderer.invoke('eco:clear', type),
  run:      (path, cmd, terminalId) => ipcRenderer.invoke('eco:run', path, cmd, terminalId),
  stop:     ()             => ipcRenderer.invoke('eco:stop'),
  status:   ()             => ipcRenderer.invoke('eco:status'),
  setUrl:   (url)          => ipcRenderer.invoke('eco:setUrl', url),
  attach:   (terminalId)   => ipcRenderer.invoke('eco:attach', terminalId),
};



const codebaseChatBridge = {
  codebaseChat: {
    getFiles:           (opts) => ipcRenderer.invoke('codebaseChat:getFiles', opts),
    getSymbols:         (opts) => ipcRenderer.invoke('codebaseChat:getSymbols', opts),
    getDependencies:    (opts) => ipcRenderer.invoke('codebaseChat:getDependencies', opts),
    getDependents:      (opts) => ipcRenderer.invoke('codebaseChat:getDependents', opts),
    getImportChain:     (opts) => ipcRenderer.invoke('codebaseChat:getImportChain', opts),
    getCircularDeps:    (opts) => ipcRenderer.invoke('codebaseChat:getCircularDeps', opts),
    getConversations:   (opts) => ipcRenderer.invoke('codebaseChat:getConversations', opts),
    newConversation:    (opts) => ipcRenderer.invoke('codebaseChat:newConversation', opts),
    getMessages:        (opts) => ipcRenderer.invoke('codebaseChat:getMessages', opts),
    saveMessage:        (opts) => ipcRenderer.invoke('codebaseChat:saveMessage', opts),
    renameConversation: (opts) => ipcRenderer.invoke('codebaseChat:renameConversation', opts),
    deleteConversation: (opts) => ipcRenderer.invoke('codebaseChat:deleteConversation', opts),
  },
};

const chatGmailBridge = {
  chatGetEmailData: (email, queryType, params) =>
    ipcRenderer.invoke('chat:getEmailData', { email, queryType, params }),
  chatGetConnectedGmailAccounts: () =>
    ipcRenderer.invoke('chat:getConnectedGmailAccounts'),
};

const codebaseMapBridge = {
  codebaseMap: {
    generate: (opts) => ipcRenderer.invoke('codebaseMap:generate', opts),
  },
};

const graphifyBridge = {
  graphifyStart:              (repoPath) => ipcRenderer.invoke('graphify:start', repoPath),
  graphifyStop:               ()          => ipcRenderer.invoke('graphify:stop'),
  graphifyCancelStart:        ()          => ipcRenderer.invoke('graphify:cancelStart'),
  graphifyRestart:            (repoPath) => ipcRenderer.invoke('graphify:restart', repoPath),
  graphifyReload:             ()          => ipcRenderer.invoke('graphify:reload'),
  graphifyIsRunning:          ()          => ipcRenderer.invoke('graphify:isRunning'),
  graphifyStatus:             ()          => ipcRenderer.invoke('graphify:status'),
  graphifyGetPort:            ()          => ipcRenderer.invoke('graphify:getPort'),
  graphifyGetInfo:            ()          => ipcRenderer.invoke('graphify:getInfo'),
  graphifyCheckStatus:        (repoPath) => ipcRenderer.invoke('graphify:checkStatus', repoPath),
  graphifyExportSymbolsJson:  ()          => ipcRenderer.invoke('graphify:exportSymbolsJson'),
  graphifyExportPrompt:       (repoPath) => ipcRenderer.invoke('graphify:exportPrompt', repoPath),
  graphifyLoadGraphFromStorage: (repoPath) => ipcRenderer.invoke('graphify:loadGraphFromStorage', repoPath),
  graphifyDetectChanges:      (repoPath) => ipcRenderer.invoke('graphify:detectChanges', repoPath),
  graphifySaveFileHashes:     (repoPath) => ipcRenderer.invoke('graphify:saveFileHashes', repoPath),
  graphifyGetChangesTabState: (repoPath) => ipcRenderer.invoke('graphify:getChangesTabState', repoPath),
  graphifyGetMountData:        (repoPath) => ipcRenderer.invoke('graphify:getMountData', repoPath),
  graphifyGenerateIncrementalPrompt: (repoPath, changedFiles) => ipcRenderer.invoke('graphify:generateIncrementalPrompt', repoPath, changedFiles),
  graphifyCheckGraphSync:     (repoPath) => ipcRenderer.invoke('graphify:checkGraphSync', repoPath),
};

contextBridge.exposeInMainWorld('envAPI', envBridge);

// Expose everything to the renderer
contextBridge.exposeInMainWorld('electronAPI', {
    ...repoBridge,
    ...generateBridge,
    ...featuresBridge,
    ...secretsBridge,
    ...apitoolBridge,
    ...workspaceBridge,
    ...gitBridge,
    ...promptsBridge,
    ...symbolIndexBridge,
    ...canvasBridge,
    ...fileseederBridge,
    ...locBridge,
    ...dbInspectorBridge,
    ...portManagerBridge,
    ...terminalBridge,
    ...errorCopBridge,
    ...docignoreManagerBridge,
    ...teamActivityBridge,
    ...blueprintBridge,
    ...profileBridge,
    ...branchBridge,
    ...codebaseChatBridge,
    ...chatGmailBridge,
    ...codebaseMapBridge,
    ...graphifyBridge,
    ...automationBridge,
    ...automationTicketsBridge,
    ...shortcutBridge,
    harnessRun: harnessBridge.harnessRun,
    harnessCheckStatus: harnessBridge.harnessCheckStatus,
    harnessPrewarm: harnessBridge.harnessPrewarm,
    harnessPrewarmStop: harnessBridge.harnessPrewarmStop,
    onHarnessEvent: harnessBridge.onHarnessEvent,
    removeHarnessListeners: harnessBridge.removeHarnessListeners,
    watcher: watcherBridge,
    eco: ecoBridge,
    researcher: researcherBridge,
    ...codebaseManagerBridge,
    ...imageBridge,
    ...videoBridge,
    ...gmailBridge,
    ...githubBridge,
    opencode: opencodeBridge,
    gemini: geminiBridge,
    windowControls,
    openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
});

contextBridge.exposeInMainWorld('projectInspector', projectInspectorBridge);

contextBridge.exposeInMainWorld('dockerAPI', dockerBridge);

contextBridge.exposeInMainWorld('serviceTrackerAPI', {
  getAll:    () => ipcRenderer.invoke('serviceTracker:getAll'),
  onUpdate:  (cb) => {
    ipcRenderer.removeAllListeners('serviceTracker:update');
    ipcRenderer.on('serviceTracker:update', (_, data) => cb(data));
  },
  offUpdate: (cb) => ipcRenderer.removeListener('serviceTracker:update', cb),
});

const repoConsoleBridge = {
  catalog:       (repoPath)                => ipcRenderer.invoke('repoConsole:catalog', { repoPath }),
  run:           (payload)                 => ipcRenderer.invoke('repoConsole:run', payload),
  tests:         (payload)                 => ipcRenderer.invoke('repoConsole:tests', payload),
  stop:          (payload)                 => ipcRenderer.invoke('repoConsole:stop', payload),
  input:         (payload)                 => ipcRenderer.invoke('repoConsole:input', payload),
  job:           (payload)                 => ipcRenderer.invoke('repoConsole:job', payload),
  history:       (payload)                 => ipcRenderer.invoke('repoConsole:history', payload),
  historyRun:    (payload)                 => ipcRenderer.invoke('repoConsole:historyRun', payload),
  historyClear:  (payload)                 => ipcRenderer.invoke('repoConsole:historyClear', payload),
  trust:         (payload)                 => ipcRenderer.invoke('repoConsole:trust', payload),
  ciDiscover:    (payload)                 => ipcRenderer.invoke('repoConsole:ciDiscover', payload),
  ciWorkflow:    (payload)                 => ipcRenderer.invoke('repoConsole:ciWorkflow', payload),
  ciPlan:        (payload)                 => ipcRenderer.invoke('repoConsole:ciPlan', payload),
  ciTrust:       (payload)                 => ipcRenderer.invoke('repoConsole:ciTrust', payload),
  ciEnvGet:      (payload)                 => ipcRenderer.invoke('repoConsole:ciEnvGet', payload),
  ciEnvSet:      (payload)                 => ipcRenderer.invoke('repoConsole:ciEnvSet', payload),
  ciEnvDelete:   (payload)                 => ipcRenderer.invoke('repoConsole:ciEnvDelete', payload),
  ciPreflight:   (payload)                 => ipcRenderer.invoke('repoConsole:ciPreflight', payload),
  ciChanges:     (payload)                 => ipcRenderer.invoke('repoConsole:ciChanges', payload),
  ciSmart:       (payload)                 => ipcRenderer.invoke('repoConsole:ciSmart', payload),
  ciRerunPlan:   (payload)                 => ipcRenderer.invoke('repoConsole:ciRerunPlan', payload),
  ciRun:         (payload)                 => ipcRenderer.invoke('repoConsole:ciRun', payload),
  pushPreview:   (payload)                 => ipcRenderer.invoke('repoConsole:pushPreview', payload),
  pushChecks:    (payload)                 => ipcRenderer.invoke('repoConsole:pushChecks', payload),
  checksPlan:    (payload)                 => ipcRenderer.invoke('repoConsole:checksPlan', payload),
  checksSettings: (payload)                => ipcRenderer.invoke('repoConsole:checksSettings', payload),
  checksRun:     (payload)                 => ipcRenderer.invoke('repoConsole:checksRun', payload),
  securityDetect:       (payload)          => ipcRenderer.invoke('security:detect', payload),
  securityDetectTarget: (payload)          => ipcRenderer.invoke('security:detectTarget', payload),
  securityGetSettings:  (payload)          => ipcRenderer.invoke('security:getSettings', payload),
  securitySetSettings:  (payload)          => ipcRenderer.invoke('security:setSettings', payload),
  securityRun:          (payload)          => ipcRenderer.invoke('security:run', payload),
  onEvent: (callback) => {
    ipcRenderer.removeAllListeners('repoConsole:event');
    ipcRenderer.on('repoConsole:event', (_, payload) => callback(payload));
  },
  onPushChecks: (callback) => {
    ipcRenderer.removeAllListeners('pushChecks:event');
    ipcRenderer.on('pushChecks:event', (_, payload) => callback(payload));
  },
};

contextBridge.exposeInMainWorld('repoConsoleAPI', repoConsoleBridge);
contextBridge.exposeInMainWorld('perfAPI', {
  sample: () => ipcRenderer.invoke('perf:sample'),
  reset: () => ipcRenderer.invoke('perf:reset'),
});
contextBridge.exposeInMainWorld('ideAPI', {
    readDir: (dirPath) => ipcRenderer.invoke('ide:readDir', dirPath),
});
contextBridge.exposeInMainWorld('ideSearchAPI', {
    search: (opts) => ipcRenderer.invoke('ide:search', opts),
});
contextBridge.exposeInMainWorld('ideSearchStream', {
    start: (opts) => ipcRenderer.invoke('ide:searchStart', opts),
    cancel: (id) => ipcRenderer.invoke('ide:searchCancel', id),
    warm: (root) => ipcRenderer.invoke('ide:searchWarm', root),
    onBatch: (callback) => {
        ipcRenderer.removeAllListeners('ide:searchBatch');
        ipcRenderer.on('ide:searchBatch', (_event, data) => callback(data));
    },
});
contextBridge.exposeInMainWorld('ideWindowAPI', {
    onHidden: (callback) => {
        ipcRenderer.removeAllListeners('ide:windowHidden');
        ipcRenderer.on('ide:windowHidden', () => callback());
    },
});
contextBridge.exposeInMainWorld('ideExtAPI', {
    detect: (root) => ipcRenderer.invoke('ideExt:detect', root),
    diagnose: (payload) => ipcRenderer.invoke('ideExt:diagnose', payload),
});
contextBridge.exposeInMainWorld('gitReposAPI', {
  listRepos:  ()        => ipcRenderer.invoke('gitAccounts:listRepos'),
  createRepo: (payload) => ipcRenderer.invoke('gitAccounts:createRepo', payload),
  clone:      (payload) => ipcRenderer.invoke('gitAccounts:clone', payload),
});
contextBridge.exposeInMainWorld('ideDebugAPI', {
    start: (payload) => ipcRenderer.invoke('ideDebug:start', payload),
    cancel: (id) => ipcRenderer.invoke('ideDebug:cancel', id),
    onBatch: (callback) => {
        ipcRenderer.removeAllListeners('ideDebug:batch');
        ipcRenderer.on('ideDebug:batch', (_event, data) => callback(data));
    },
});
contextBridge.exposeInMainWorld('ideWatchAPI', {
    status: (root) => ipcRenderer.invoke('ideWatch:status', root),
    dirs: (list) => ipcRenderer.invoke('ideWatch:dirs', list),
});
contextBridge.exposeInMainWorld('ideLineAPI', {
    diff: (root, file) => ipcRenderer.invoke('ide:gitLines', { root, file }),
});
contextBridge.exposeInMainWorld('ideClipAPI', {
    paste: (payload) => ipcRenderer.invoke('ide:fsPaste', payload),
});
contextBridge.exposeInMainWorld('ideHistoryAPI', {
    op: (payload) => ipcRenderer.invoke('ide:fsOp', payload),
});
contextBridge.exposeInMainWorld('gitReposPageAPI', {
  page: (payload) => ipcRenderer.invoke('gitAccounts:listReposPage', payload),
});
contextBridge.exposeInMainWorld('versionsAPI', {
  list:  ()           => ipcRenderer.invoke('versions:list'),
  read:  (id, file)   => ipcRenderer.invoke('versions:read', id, file),
  asset: (relPath)    => ipcRenderer.invoke('versions:asset', relPath),
});
contextBridge.exposeInMainWorld('versionsEditAPI', {
  create: (payload) => ipcRenderer.invoke('versions:create', payload),
});
contextBridge.exposeInMainWorld('hibernateAPI', {
  getState: () => ipcRenderer.invoke('hibernate:getState'),
  setAfter: (sec) => ipcRenderer.invoke('hibernate:setAfter', sec),
  wake: () => ipcRenderer.invoke('hibernate:wake'),
  feature: (id, action) => ipcRenderer.invoke('hibernate:feature', { id, action }),
  onState: (callback) => {
    ipcRenderer.removeAllListeners('hibernate:state');
    ipcRenderer.on('hibernate:state', (_event, data) => callback(data));
  },
});
contextBridge.exposeInMainWorld('reqLibraryAPI', {
  load:           (payload) => ipcRenderer.invoke('reqLib:load', payload),
  updateProfile:  (payload) => ipcRenderer.invoke('reqLib:updateProfile', payload),
  syncPresets:    (payload) => ipcRenderer.invoke('reqLib:syncPresets', payload),
  upsertSpec:     (payload) => ipcRenderer.invoke('reqLib:upsertSpec', payload),
  deleteSpec:     (payload) => ipcRenderer.invoke('reqLib:deleteSpec', payload),
  duplicateSpec:  (payload) => ipcRenderer.invoke('reqLib:duplicateSpec', payload),
  toggleFavorite: (payload) => ipcRenderer.invoke('reqLib:toggleFavorite', payload),
  markViewed:     (payload) => ipcRenderer.invoke('reqLib:markViewed', payload),
  addItem:        (payload) => ipcRenderer.invoke('reqLib:addItem', payload),
  renameItem:     (payload) => ipcRenderer.invoke('reqLib:renameItem', payload),
  deleteItem:     (payload) => ipcRenderer.invoke('reqLib:deleteItem', payload),
  importLibrary:  (payload) => ipcRenderer.invoke('reqLib:importLibrary', payload),
});
contextBridge.exposeInMainWorld('ideRevertAPI', {
    run: (payload) => ipcRenderer.invoke('ide:revertChanges', payload),
});
contextBridge.exposeInMainWorld('ideStructureAPI', {
    build: (payload) => ipcRenderer.invoke('generate:structureText', payload),
});
contextBridge.exposeInMainWorld('deployAPI', {
  load:           (payload) => ipcRenderer.invoke('deploy:load', payload),
  search:         (payload) => ipcRenderer.invoke('deploy:search', payload),
  suggest:        (payload) => ipcRenderer.invoke('deploy:suggest', payload),
  saveAccount:    (payload) => ipcRenderer.invoke('deploy:saveAccount', payload),
  deleteAccount:  (payload) => ipcRenderer.invoke('deploy:deleteAccount', payload),
  saveTarget:     (payload) => ipcRenderer.invoke('deploy:saveTarget', payload),
  deleteTarget:   (payload) => ipcRenderer.invoke('deploy:deleteTarget', payload),
  setUi:          (payload) => ipcRenderer.invoke('deploy:setUi', payload),
  openTab:        (payload) => ipcRenderer.invoke('deploy:openTab', payload),
  closeTab:       (payload) => ipcRenderer.invoke('deploy:closeTab', payload),
  closeAll:       ()        => ipcRenderer.invoke('deploy:closeAll'),
  layout:         (payload) => ipcRenderer.invoke('deploy:layout', payload),
  hide:           ()        => ipcRenderer.invoke('deploy:hide'),
  nav:            (payload) => ipcRenderer.invoke('deploy:nav', payload),
  openExternal:   (payload) => ipcRenderer.invoke('deploy:openExternal', payload),
  onViewState: (callback) => {
    ipcRenderer.removeAllListeners('deploy:viewState');
    ipcRenderer.on('deploy:viewState', (_event, data) => callback(data));
  },
});
contextBridge.exposeInMainWorld('deployGithubAPI', {
  status: (accountId) => ipcRenderer.invoke('deploy:githubStatus', { accountId }),
  logout: (accountId) => ipcRenderer.invoke('deploy:githubLogout', { accountId }),
});
contextBridge.exposeInMainWorld('storageInspectorAPI', {
  catalog:      ()        => ipcRenderer.invoke('storageInspector:catalog'),
  dbTables:     (payload) => ipcRenderer.invoke('storageInspector:dbTables', payload),
  dbRows:       (payload) => ipcRenderer.invoke('storageInspector:dbRows', payload),
  readFile:     (payload) => ipcRenderer.invoke('storageInspector:readFile', payload),
  listDir:      (payload) => ipcRenderer.invoke('storageInspector:listDir', payload),
  showInFolder: (payload) => ipcRenderer.invoke('storageInspector:showInFolder', payload),
});
contextBridge.exposeInMainWorld('wakaOauthAPI', {
  status:     ()                         => ipcRenderer.invoke('wakatime:oauthStatus'),
  saveApp:    (clientId, clientSecret)   => ipcRenderer.invoke('wakatime:oauthSaveApp', { clientId, clientSecret }),
  connect:    ()                         => ipcRenderer.invoke('wakatime:oauthConnect'),
  cancel:     ()                         => ipcRenderer.invoke('wakatime:oauthCancel'),
  disconnect: ()                         => ipcRenderer.invoke('wakatime:oauthDisconnect'),
});
contextBridge.exposeInMainWorld('csSuspendAPI', {
  suspend: (ids) => ipcRenderer.invoke('opencode:termSuspend', ids),
  resume:  (ids) => ipcRenderer.invoke('opencode:termResume', ids),
});
contextBridge.exposeInMainWorld('repoDetailsAPI', {
  get: (payload) => ipcRenderer.invoke('repoDetails:get', payload),
});
const { webUtils: _pdfmWebUtils } = require('electron');

contextBridge.exposeInMainWorld('pdfMasterAPI', {
  status:      ()        => ipcRenderer.invoke('pdfMaster:status'),
  pickPdf:     ()        => ipcRenderer.invoke('pdfMaster:pickPdf'),
  inspect:     (payload) => ipcRenderer.invoke('pdfMaster:inspect', payload),
  renderPage:  (payload) => ipcRenderer.invoke('pdfMaster:renderPage', payload),
  convertToDocx: (payload) => ipcRenderer.invoke('pdfMaster:convertToDocx', payload),
  cancel:      (jobId)   => ipcRenderer.invoke('pdfMaster:cancel', { jobId }),
  saveReport:  (payload) => ipcRenderer.invoke('pdfMaster:saveReport', payload),
  getPathForFile: (file) => {
    try {
      return _pdfmWebUtils.getPathForFile(file);
    } catch (_) {
      return (file && file.path) || '';
    }
  },
  onProgress: (callback) => {
    ipcRenderer.removeAllListeners('pdfMaster:progress');
    ipcRenderer.on('pdfMaster:progress', (_event, data) => callback(data));
  },
});
contextBridge.exposeInMainWorld('pdfWriterAPI', {
  analyze: (payload) => ipcRenderer.invoke('pdfMaster:analyzeWriter', payload),
  write:   (payload) => ipcRenderer.invoke('pdfMaster:writePdf', payload),
});
contextBridge.exposeInMainWorld('ideDbAPI', {
    detect: (root) => ipcRenderer.invoke('ideDb:detect', { root }),
    open: (file) => ipcRenderer.invoke('ideDb:open', { file }),
    schema: (payload) => ipcRenderer.invoke('ideDb:schema', payload),
    rows: (payload) => ipcRenderer.invoke('ideDb:rows', payload),
    query: (payload) => ipcRenderer.invoke('ideDb:query', payload),
});
contextBridge.exposeInMainWorld('automationPassiveAPI', {
  get: () => ipcRenderer.invoke('automationPassive:get'),
  set: (patch) => ipcRenderer.invoke('automationPassive:set', patch),
  primer: (repoPath) => ipcRenderer.invoke('automationPassive:primer', { repoPath }),
  clearBindings: () => ipcRenderer.invoke('automationPassive:clearBindings'),
});
contextBridge.exposeInMainWorld('projectReadyAPI', {
  scan: (repoPath) => ipcRenderer.invoke('projectReady:scan', repoPath),
  run: (repoPath, rels) => ipcRenderer.invoke('projectReady:run', repoPath, rels),
  cancel: (repoPath) => ipcRenderer.invoke('projectReady:cancel', repoPath),
  onEvent: (callback) => {
    ipcRenderer.removeAllListeners('projectReady:event');
    ipcRenderer.on('projectReady:event', (_event, payload) => callback(payload));
  },
});
contextBridge.exposeInMainWorld('deployProbeAPI', {
  probe: (url) => ipcRenderer.invoke('deploy:probe', { url }),
});
contextBridge.exposeInMainWorld('deployLiveAPI', {
  check: (payload) => ipcRenderer.invoke('deploy:check', payload),
});
