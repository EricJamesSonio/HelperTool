1. Audit summary

Build and packaging

• Code/package.json:6 sets the entry point to main.js. npm run build:win runs npm run build:security-crawler and then electron-builder --win; the crawler build uses Python/PyInstaller and runs a smoke test by default (Code/package.json:11-18; Code/scripts/build-security-crawler.mjs:27-54,86-115).
• The builder config specifies appId: com.eric.helpertool, product name ES Code, Windows nsis, and a non-one-click installer that allows choosing the installation directory (Code/package.json:24-27,61-69). There is no explicit signing or auto-update configuration in this manifest; I found no updater implementation or protocol registration in the inspected application source.
• The app is packaged with asar; explicit asarUnpack entries include grammars, security-crawler engine files, node-pty, web-tree-sitter, sql.js, tree-sitter packages, and FFprobe. extraResources currently includes rules and the built security crawler, but no Rust binary or PDF engine (Code/package.json:30-59).
• files: ["**/*"] includes app files except the crawler build and dist directories (Code/package.json:30-34). npmRebuild is false (:69), relevant to existing and future native modules.
• The PDF sidecar looks for a packaged executable under process.resourcesPath/pdf-master-engine, but build:win does not build it and extraResources does not include it. Its runtime fallback tries Python launchers (Code/services/pdfMaster/sidecar.js:22-43; Code/package.json:11-18,45-59).

Electron process architecture

• main.js is the Electron main entry. It sets userData to %APPDATA%\helper-tool, starts database initialization, starts the task worker, creates the primary window, and registers IPC (Code/main.js:12-17,209-218,293-...).
• The primary window loads renderer/index.html with preload.js; its renderer entry is renderer/app.js (Code/main.js:444-479; Code/renderer/index.html:407-410). Context isolation is enabled and Node integration is disabled (Code/main.js:455-465).
• The main process creates the tray and its menu (Code/main.js:544-590). There is one primary BrowserWindow creation site plus an optional second BrowserWindow in ecoTool.js; the Researcher UI uses an embedded BrowserView, not another top-level window (Code/main.js:444-446; Code/ecoTool.js:4,210; Code/ipc/researcher_ipc.js:69-106).
• Main-process shortcuts are window-control IPC. UI keyboard shortcuts are registered in the renderer; I found no globalShortcut or Electron protocol-handler registration (Code/main.js:422-429; Code/renderer/app.js:549,565).
• The main process does both orchestration and work. It mostly coordinates windows, services, and IPC, but also runs potentially expensive synchronous filesystem traversal/search, graph/hash analysis, and synchronous SQL.js queries in several IPC paths (details below).

Existing offloading and state

• workerProxy forks worker-service/worker.js and uses request IDs, timeouts, queues, progress messages, restart logic, and process lifecycle management (Code/ipc/workerProxy.js:1-...). It handles directory walking, LOC scanning, DB inspector operations, video, image conversion, and OCR among other tasks (Code/worker-service/worker.js:9-36).
• indexerProxy already runs indexer-service/indexer.js as a long-lived child using Electron’s Node runtime and newline-delimited JSON (Code/ipc/indexerProxy.js:1-...; spawn at :70-81). It queues requests, sends progress events, and restarts on exit.
• Main-process SQL.js databases are still synchronous in-memory DBs. Main owns the symbol-index DB at userData/symbol-index/index.db and chat DB at userData/helperchat/chat.db; DB export/serialization is done before a worker thread writes some files (Code/database/db.js:6-7,36-...; Code/database/chatDb.js:6-7,32,118-159). The indexer child also has its own SQL.js DB and symbol cache (Code/indexer-service/indexer.js:...).
• Config is a cached JSON file at userData/helper-config.json; normal writes are debounced, but config reads and some writes are synchronous (Code/config/config.js:5-6,71-108).
• Other long-lived state includes indexer and task-worker pending request maps/queues, main DB handles, IDE search corpus/cache, file watchers, graphify child-process state, and PDF sidecar pending jobs (Code/ipc/indexerProxy.js:...; Code/ipc/workerProxy.js:...; Code/ipc/ide_ipc.js:...; Code/ipc/graphify_ipc.js:135-200; Code/services/pdfMaster/sidecar.js:...).

Workload inventory

These are static findings, not runtime measurements. “Frequency” is therefore expressed as the triggering user operation; actual repo sizes and time spent need profiling.

┌────────────────────────────────────┬────────────────────────────────────────────────┬─────────────────────────────────────┬───────────────────────┐
│ Workload                           │ Evidence                                       │ Static profile and current context  │ Rust assessment       │
├────────────────────────────────────┼────────────────────────────────────────────────┼─────────────────────────────────────┼───────────────────────┤
│ Symbol indexing: walk, read, hash, │ Code/ipc/symbolIndex_ipc.js:100-148;           │ One full matching-file walk per     │ Strong, but           │
│ parse, DB writes                   │ Code/indexer-service/indexer.js:877-908,936-95 │ indexing run, then batches of 10 in │ late-stage.           │
│                                    │ 4; Code/indexer-service/parser.js:1-161;       │ the service. It reads files,        │ Long-lived sidecar    │
│                                    │ Code/indexer/parser.js:4-60                    │ computes MD5, parses source and     │ fits                  │
│                                    │                                                │ writes symbols/imports. The normal  │ scanning/parsing. DB  │
│                                    │                                                │ path is a child process; a fallback │ ownership/schema      │
│                                    │                                                │ indexes in the main process         │ parity and the two    │
│                                    │                                                │ (symbolIndex_ipc.js:100-148). There │ differing parsers     │
│                                    │                                                │ are two parser paths: regex         │ make this a larger    │
│                                    │                                                │ extraction in indexer-service and   │ migration.            │
│                                    │                                                │ Tree-sitter WASM extraction in      │                       │
│                                    │                                                │ indexer. The latter skips files     │                       │
│                                    │                                                │ over 512 KB                         │                       │
│                                    │                                                │ (indexer/parser.js:5-6).            │                       │
├────────────────────────────────────┼────────────────────────────────────────────────┼─────────────────────────────────────┼───────────────────────┤
│ IDE file/folder search and corpus  │ Code/ipc/ide_ipc.js:11-30,140-...; loops at    │ A search may walk all files under a │ Strong. Long-lived    │
│ warming                            │ :343,409,477,516; handlers at :726-769         │ repo, warm a cached corpus up to 60 │ sidecar with          │
│                                    │                                                │ million characters, split files     │ streaming batches and │
│                                    │                                                │ into lines, score matches, and emit │ explicit              │
│                                    │                                                │ result batches. It is asynchronous  │ cancellation.         │
│                                    │                                                │ for file I/O but executes scoring   │                       │
│                                    │                                                │ and loops in the main process.      │                       │
│                                    │                                                │ Search runs on UI requests; the     │                       │
│                                    │                                                │ code supports cancellation and      │                       │
│                                    │                                                │ bounded results                     │                       │
│                                    │                                                │ (:11-30,207-245,726-769).           │                       │
├────────────────────────────────────┼────────────────────────────────────────────────┼─────────────────────────────────────┼───────────────────────┤
│ Project inspection and API         │ Code/project-inspector/inspector.js:432-450,50 │ Recursively traverses repo          │ Strong. Unary sidecar │
│ endpoint scanning                  │ 3-... ,793-... ,962-1022;                      │ directories, synchronously          │ requests; no deep     │
│                                    │ Code/project-inspector/ipc.js:6-... ,46-...    │ reads/parses manifests and source   │ Electron dependency   │
│                                    │                                                │ files, and scans lines for          │ in the scan logic.    │
│                                    │                                                │ endpoints. Triggered by             │                       │
│                                    │                                                │ inspect/API-scan actions. This runs │                       │
│                                    │                                                │ on the main process.                │                       │
├────────────────────────────────────┼────────────────────────────────────────────────┼─────────────────────────────────────┼───────────────────────┤
│ Graphify change detection /        │ Code/database/changeDetector.js:31-48,213-250, │ Walks indexed file metadata,        │ Strong. Read-only     │
│ content hashing                    │ 269-309; calls in                              │ synchronously reads selected repo   │ unary request is a    │
│                                    │ Code/ipc/graphify_ipc.js:818,913,967,1018,1054 │ files, normalizes text and SHA-256  │ clean first migration │
│                                    │                                                │ hashes it; loops through            │ boundary.             │
│                                    │                                                │ previous/current hash maps and      │                       │
│                                    │                                                │ graph data. Triggered by Graphify   │                       │
│                                    │                                                │ checks and prompt generation. This  │                       │
│                                    │                                                │ can block main on large repos.      │                       │
├────────────────────────────────────┼────────────────────────────────────────────────┼─────────────────────────────────────┼───────────────────────┤
│ Codebase map / flow graph          │ Code/ipc/codebaseMap_ipc.js:1-24;              │ CPU-heavy in-memory loops over      │ Conditional. Sidecar  │
│ generation                         │ Code/database/codebaseMap.js:33-...;           │ files, symbols, and imports to      │ is feasible, but JSON │
│                                    │ Code/database/codebaseFlow.js:116-...          │ construct maps/graphs; called when  │ serialization and     │
│                                    │                                                │ generating the view, in the main    │ output size may erase │
│                                    │                                                │ process. Input/output size depends  │ gains. Measure before │
│                                    │                                                │ on indexed repo size.               │ scheduling.           │
├────────────────────────────────────┼────────────────────────────────────────────────┼─────────────────────────────────────┼───────────────────────┤
│ Main SQL.js database operations    │ Code/database/db.js:36-... ,330-...;           │ DB files are read asynchronously,   │ Hard to move naively. │
│                                    │ Code/database/chatDb.js:36-... ,118-159;       │ then SQL.js/WASM opens and operates │ A single Rust owner   │
│                                    │ DB-facing IPC includes                         │ synchronously in main. DB export    │ could help, but many  │
│                                    │ Code/ipc/dbInspector_ipc.js:...                │ also runs synchronously before the  │ modules import the JS │
│                                    │                                                │ write worker handles disk output;   │ DB API. Keep small    │
│                                    │                                                │ chat close has a synchronous flush. │ CRUD in Node until    │
│                                    │                                                │ Per-query load is unknown.          │ ownership can be      │
│                                    │                                                │                                     │ consolidated.         │
├────────────────────────────────────┼────────────────────────────────────────────────┼─────────────────────────────────────┼───────────────────────┤
│ LOC scan, folder walk/tree         │ Code/worker-service/tasks/loc.js:18-94;        │ Directory traversal and file reads  │ Weak initially.       │
│                                    │ Code/worker-service/tasks/walkDir.js:...;      │ occur in the forked worker on the   │ Already off the UI    │
│                                    │ Code/ipc/repo_ipc.js:98-...                    │ normal path. walkDir uses           │ thread; only          │
│                                    │                                                │ synchronous recursion, but it is in │ reconsider if         │
│                                    │                                                │ the worker; folder tree has a Node  │ measurements show     │
│                                    │                                                │ fallback if the worker is           │ worker throughput is  │
│                                    │                                                │ unavailable.                        │ inadequate.           │
├────────────────────────────────────┼────────────────────────────────────────────────┼─────────────────────────────────────┼───────────────────────┤
│ External DB scan/query (Postgres,  │ Code/ipc/dbInspector_ipc.js:38-... ,47-...     │ Network connections, schema scans,  │ Weak. Existing        │
│ MySQL, SQLite, MongoDB)            │ ,173-...;                                      │ row gathering, and queries are      │ offload works; driver │
│                                    │ Code/worker-service/tasks/dbInspector.js:...   │ already dispatched to the task      │ behavior and DB       │
│                                    │                                                │ worker. Main persists returned      │ dialects raise parity │
│                                    │                                                │ schema snapshots in its local       │ cost.                 │
│                                    │                                                │ SQL.js DB.                          │                       │
├────────────────────────────────────┼────────────────────────────────────────────────┼─────────────────────────────────────┼───────────────────────┤
│ Video                              │ Code/ipc/video_ipc.js:34-...;                  │ CPU-heavy FFmpeg work and FFprobe   │ Weak. Keep the domain │
│ compression/render/GIF/preview     │ Code/worker-service/tasks/videoCompress.js:1-. │ metadata subprocesses run from the  │ engine and current    │
│                                    │ ..; videoRender.js, videoPreview.js,           │ task worker. FFmpeg is the actual   │ worker boundary. Rust │
│                                    │ videoToGif.js                                  │ media engine                        │ orchestration does    │
│                                    │                                                │ (videoCompress.js:23,101).          │ not replace FFmpeg.   │
├────────────────────────────────────┼────────────────────────────────────────────────┼─────────────────────────────────────┼───────────────────────┤
│ Image conversion and OCR           │ Code/ipc/image_ipc.js:12-... ,57-... ,74-...;  │ Sharp does raster transforms; ICO   │ Weak. Sharp and       │
│                                    │ Code/worker-service/tasks/imageConvert.js:1-.. │ conversion loops over requested     │ Tesseract already     │
│                                    │ .; imageToText.js:...                          │ sizes. OCR prepares image buffers   │ supply                │
│                                    │                                                │ and runs Tesseract worker           │ optimized/native/WASM │
│                                    │                                                │ recognition per file. These run in  │ work; preserve        │
│                                    │                                                │ the task worker, with progress      │ existing behavior.    │
│                                    │                                                │ events.                             │                       │
├────────────────────────────────────┼────────────────────────────────────────────────┼─────────────────────────────────────┼───────────────────────┤
│ PDF                                │ Code/ipc/pdfMaster_ipc.js:...;                 │ Up to 500 MB PDF input is validated │ Weak for Rust now.    │
│ inspection/conversion/render/write │ Code/services/pdfMaster/sidecar.js:22-43,152-. │ in main;                            │ Existing sidecar is   │
│                                    │ ..; Code/pdf-master/engine/                    │ parsing/rendering/conversion is     │ already the right     │
│                                    │                                                │ delegated to a Python sidecar with  │ boundary; Rust        │
│                                    │                                                │ progress, timeouts and job          │ replacement would add │
│                                    │                                                │ cancellation. Main retains dialogs, │ format/library parity │
│                                    │                                                │ path validation and result          │ risk.                 │
│                                    │                                                │ forwarding.                         │                       │
├────────────────────────────────────┼────────────────────────────────────────────────┼─────────────────────────────────────┼───────────────────────┤
│ Security crawler                   │ Code/services/security/crawler/sidecar.js:10-. │ Python crawler is built into a      │ Weak. Retain its      │
│                                    │ .. ,67-...; Code/package.json:11-18,54-58      │ standalone executable and included  │ current bundle/engine │
│                                    │                                                │ as an extraResource; it is a        │ unless the crawler    │
│                                    │                                                │ process boundary, not an            │ itself becomes a      │
│                                    │                                                │ Electron-main scan.                 │ measured bottleneck.  │
├────────────────────────────────────┼────────────────────────────────────────────────┼─────────────────────────────────────┼───────────────────────┤
│ Git, terminal, test and other tool │ Code/ipc/terminal_ipc.js:46-51,285-...;        │ PTYs, Git CLI calls, shell/test     │ Weak. Keep            │
│ processes                          │ Code/ipc/ide_ipc.js:533-...;                   │ jobs and external tool invocations  │ Node/Electron         │
│                                    │ Code/consoleRunner.js:472-517;                 │ are integration work, often         │ orchestration; Rust   │
│                                    │ Code/ipc/harness_ipc.js:...                    │ asynchronous or already             │ is not a useful       │
│                                    │                                                │ process-based.                      │ replacement for the   │
│                                    │                                                │                                     │ external tools or PTY │
│                                    │                                                │                                     │ API.                  │
├────────────────────────────────────┼────────────────────────────────────────────────┼─────────────────────────────────────┼───────────────────────┤
│ Small config, UI CRUD, dialogs,    │ Code/config/config.js:5-...;                   │ Some synchronous file operations    │ Weak. Keep in Node.   │
│ notifications, menu/window control │ Code/main.js:422-590; relevant IPC modules     │ exist, but values are typically     │                       │
│                                    │ below                                          │ small and logic is coupled to       │                       │
│                                    │                                                │ Electron UI APIs.                   │                       │
└────────────────────────────────────┴────────────────────────────────────────────────┴─────────────────────────────────────┴───────────────────────┘

The backend uses Node built-ins including fs, path, crypto, os, child_process, events, readline, worker_threads, http, https, net, url, and util; representative use is in Code/main.js:13, Code/database/changeDetector.js:4-5, Code/ipc/indexerProxy.js:1-5, Code/ipc/workerProxy.js:1-3, Code/ipc/ide_ipc.js:533, and Code/worker-service/tasks/videoCompress.js:1-3. Native/binary-relevant dependencies include node-pty, sharp, FFmpeg/FFprobe, sql.js, web-tree-sitter, Tree-sitter WASM grammars, and Tesseract.js (Code/package.json:78-105). These do not all need Rust equivalents; several are already optimized engines or UI/system integration.

IPC surface

Below, prefix:{a,b} denotes the exact channel names prefix:a and prefix:b. Static main registrations and the dynamic registration helpers were inspected. The preload maps renderer calls to these channel names (Code/preload.js:1-1113 and bridge files under Code/preload/).

• Shell/window: get-app-start-time, window:{minimize,maximize,close}, shell:openExternal (Code/main.js:293,422-429). Window control and external URL opening are UI-only.
• App/repo/config: select-repo, select-folder, getFolderTree, get-user-data-path, open-docignore, open-global-docignore, get-docignore, get-last-selected, set-last-selected, get-active-project, set-active-project, read-file, write-file, save-file-dialog, get-ignored-extensions, set-ignored-extensions, get-folder-filters, set-folder-filters, repos:recent, session-notes/password channels, and docignore:{get-global,set-global,get-repo,set-repo,clear-cache} (Code/ipc/repo_ipc.js:11-... ,98-... ,140-... ,196-... ,297-... ,324-382; Code/ipc/recentRepos_ipc.js:7; Code/ipc/docignoreManager_ipc.js:43-68). Mostly UI/config; folder-tree and bulk file operations can be I/O-heavy.
• Feature/config stores: features-{get,set}, apiTool{GetAll,SaveAll}, workspace{GetAll,SaveAll,ExportBackup,ImportBackup}, canvas:{listBoards,createBoard,saveBoard,loadBoard,deleteBoard,renameBoard}, automation:{list,load,save,delete,rename}, blueprint:*, kit:*, and motherbox:get (Code/ipc/features_ipc.js:26-37; apitool_ipc.js:8-18; workspace_ipc.js:229-311; canvas_ipc.js:6-83; automation_ipc.js:5-41; blueprintLibrary/handlers.js:9-111; kitHandlers.js:17-79; motherBoxHandlers.js:5). These are mainly UI and local CRUD.
• Index/codebase: symbolIndex:{init,check,startIndexing,getStatus,search,getDirtyCount,reindexDirty,reset,delete,stopWatcher,getManaged,getSymbolTypes,getIndexedFiles,getIndexedFileList,getFileSymbols,getDirtyFiles,reindexFile,getFileDeps,proxyIndexFile,proxySearch,proxyGetSymbols}, codebaseChat:{getFiles,getSymbols,getDependencies,getDependents,getImportChain,getCircularDeps,getConversations,newConversation,getMessages,saveMessage,renameConversation,deleteConversation}, codebaseMap:generate, and graphify:{start,stop,cancelStart,reload,restart,isRunning,status,getPort,getInfo,checkStatus,exportSymbolsJson,exportPrompt,loadGraphFromStorage,generateIncrementalPrompt,checkGraphSync,saveFileHashes,detectChanges,getMountData,getChangesTabState} (Code/ipc/symbolIndex_ipc.js:74-520; codebbaseChat_ipc.js:14-130; codebaseMap_ipc.js:7-24; graphify_ipc.js:... ,721-1110). These front indexing, graph, hash, and DB work; they are the main Rust candidates.
• Repo and IDE file operations/search: cm:{renameFile,deleteFile,createFiles,createFolder,moveFile,pickFiles,importFiles}, ide:{gitLines,fsOp,fsPaste,readDir,searchStart,searchCancel,searchWarm,revertChanges}, projectInspector:{inspect,get,list,delete,scanApi,getApiEndpoints}, and loc:{scan,openFile} (Code/ipc/codebaseManager_ipc.js:28-133; ide_ipc.js:573-818; project-inspector/ipc.js:6-57; loc_ipc.js:6-18). Search and project scans are heavy; dialogs and file-management actions are UI-oriented.
• Database inspector: dbInspector:{testConnection,scan,refreshSnapshot,executeQuery,listConnections,saveConnection,deleteConnection,getSnapshots,getGraphData,getTableDetails,encrypt,saveSeed,deleteSeed,exportPdf,gatherTables} plus preload dbInspector:decrypt (Code/ipc/dbInspector_ipc.js:38-260; dbInspectorGather.js:19; dbInspectorPdf.js:170; preload Code/preload.js:215-231). External scans/queries are worker-backed; local snapshot CRUD stays in main.
• Media: image:{getMetadata,pickOutputFolder,revealFile,pickFiles,convert,ocr} and video:{pickFile,pickOutputFolder,revealFile,getMetadata,compress,gif,render,preview} (Code/ipc/image_ipc.js:12-...; video_ipc.js:5-...). Heavy operations are worker-backed; pick/reveal handlers are UI.
• Git/terminal/tools: git:* (status/stage/unstage/commit/push/diff/log/file-log/file-content/diff-commits/branches/branch and merge operations/conflict operations/graph/commit details/inspect operations), gitAccounts:*, terminal:{listShells,spawn,write,resize,kill,hasRunningInRepo}, harness:{checkStatus,run,prewarm,prewarmStop,stop}, docker:*, opencode:*, gemini:*, port-manager:*, openWith:*, and versions:* (Code/ipc/git_ipc.js:47-570; gitInspect_ipc.js:339-343; gitAccounts_ipc.js:655-888; terminal_ipc.js:283-406; harness_ipc.js:26-65; docker_ipc.js:5-85; opencode_ipc.js:235-686; gemini_ipc.js:64-73; portManager.js:206-207; openWith.js:180-192; versions_ipc.js:299-302). Mostly process/tool and UI integration, not a Rust-first boundary.
• Remaining feature namespaces: automationTickets:*, automation-bridge:*, prompts-*, fileseeder:*, flow:*, env:*, error-cop:*, watcher:*, eco:*, team-activity:*, profile:*, wakatime:*, gmail:*, github:*, researcher:*, researcherAssist:*, shortcut:*, hibernate:*, serviceTracker:*, reqLib:*, repoConsole:*, security:*, deploy:*, storageInspector:*, and ideDb:* (Code/ipc/automationTickets_ipc.js:88-302; automation_bridge_ipc.js:8-38; prompts_ipc.js:11-43; fileseeder_ipc.js:98-231; env_ipc.js:75-153; error_cop_ipc.js:47-210; watcher_ipc.js:72-189; teamActivityFeed.js:198-222; profile.js:625-779; wakatime_ipc.js:539-598; gmail_ipc.js:70-270; github_ipc.js:115-272; researcher_ipc.js:69-161; researcherAssist_ipc.js:30-47; shortcut_ipc.js:35-42; hibernate.js:215-241; serviceTracker_ipc.js:28; reqLibrary_ipc.js:59,89-100; repoConsole_ipc.js:63-243; security_ipc.js:141-218; deploy_ipc.js:313-397; storageInspector_ipc.js:613-747; ideDb_ipc.js:82,136-237). Security detection/scans and repo-console jobs include backend work; most of these APIs are UI state, external-service, or Electron orchestration.
• Renderer event channels: progress-update, prefetch:ready, symbolIndex:{progress,error,dirtyChanged}, terminal:{data,exit,ready}, error-cop:{new-error,unread-count,timeline-event}, window:maximize-changed, openWith:files, profile:dataChanged, video:{progress,gifProgress,renderProgress,previewProgress}, image:{convertProgress,ocrProgress}, github:bundleProgress, harness:event, repoConsole:event, pushChecks:event, ide:searchBatch, ide:windowHidden, ideDebug:batch, hibernate:state, pdfMaster:progress, plus automation, Gmail, Opencode, Git-account, and deploy events (Code/preload.js:37-41,124-155,248-... ,549-... ,603,679-... ,704-... ,924-... ,949-... ,972,1006,1095). ipcRenderer.send is used for window:minimize, window:maximize, and window:close (Code/preload.js:321-323).

2. Feasibility verdict and candidate classification

Verdict: yes. This codebase can introduce a Rust backend incrementally while Electron remains the UI host. It already has child-process request protocols, progress forwarding, worker lifecycle handling, and a packaged extraResources precedent (Code/ipc/indexerProxy.js:70-...; workerProxy.js:44-...; package.json:45-59). No renderer or preload behavior needs to change: keep the existing IPC channels and put routing behind main-process adapters.

Strong Rust candidates: IDE search/corpus work, synchronous project inspection/API scanning, and Graphify file hashing/change detection. These are meaningful main-thread work with fairly narrow file/data boundaries. Indexing is also a strong technical candidate for throughput, but it is already isolated in a child and has significant parser and DB parity work.

Weak/not worth moving now: media transformations already handled by FFmpeg/Sharp/Tesseract workers; PDF operations already isolated in a Python sidecar; security crawler already shipped as a sidecar; remote DB drivers already run in a worker; Git, PTY, dialogs, notifications, and small config/CRUD paths. These either already avoid blocking the UI or are tightly coupled to existing Node/Electron/external-tool APIs.

Blockers and correctness risks:

• DB ownership: SQL.js state exists in main and in the indexer process, and many JS modules call its API. Two writers or a new Rust schema without a single owner risks stale indexes and data loss (Code/database/db.js:...; Code/indexer-service/indexer.js:...). Keep existing storage as the source of truth initially; do not migrate DB ownership as an early batch.
• Different parsers: the main fallback uses Tree-sitter and a 512 KB cap, while indexer-service/parser.js is regex-based and does not show that same cap (Code/indexer/parser.js:5-6; Code/indexer-service/parser.js:1-...). A Rust parser must match the actual path being replaced, including symbol types, line/column conventions, import resolution, and error handling.
• Streaming and IPC semantics: IDE and indexer progress messages are ordered events, not merely final results. Keep the existing event names, payloads, ordering, and cancellation semantics. Large result batches incur extra JSON serialization and copies.
• Type and serialization differences: JSON cannot directly preserve undefined, BigInt, binary buffers, or all JS numeric edge cases. Existing Electron IPC uses structured cloning in places; sidecar JSON does not. Define explicit field/null/value conventions and test Windows paths, Unicode, and file casing.
• Cancellation and errors: IDE search has cancellation; PDF has job IDs and cancellation; several worker tasks have timeout/error wrappers. A timeout does not imply that a sidecar job stopped. Use request/job IDs and explicit cancel messages. Do not silently retry a mutating operation through Node after Rust may have partially applied it.
• Windows packaging/runtime: a sidecar must be found outside app.asar, and Windows executable signing, SmartScreen/AV review, process shutdown, and installer inclusion need explicit testing. An N-API module avoids process IPC but adds Electron/Node ABI and rebuild complexity.

3. Recommended overall integration

Use a sidecar-first hybrid, with the sidecar as the only initial Rust mechanism.

The reason is fit with this codebase: it already uses a newline-delimited JSON child for indexing and a request/progress child-process proxy for tasks; Electron 44 plus npmRebuild: false makes adding a Rust .node module a less isolated first step (Code/ipc/indexerProxy.js:70-81; Code/ipc/workerProxy.js:44-...; Code/package.json:69,72-73). Start with a local stdio protocol rather than a network socket: no port management, firewall behavior, or network exposure. Use versioned JSON messages, request IDs, bounded payloads, and event frames for streaming. Prefer sending paths/options instead of large file contents.

Consider napi-rs only later if profiling identifies tiny, hot calls whose serialization cost matters and whose API can be kept synchronous-free. Its Electron runtime ABI/prebuild compatibility must be tested against the shipped Electron version; it should not become a workaround for unmeasured performance.

4. Incremental batch plan

All batches keep the existing Electron IPC contract. A workload-specific flag defaults off; when off, the existing Node path is authoritative. Start in shadow mode (compare Rust and Node results, return Node output), then opt in only after parity. For read-only work, fallback on sidecar startup failure is safe. For mutations, fallback only before Rust accepts/starts the operation.

┌────────────────┬──────────────────────────────────────────────────────────────────┬───────────────────────────────────────────────────────────────┐
│ Batch          │ Boundary and contract                                            │ Electron-side files and parity/rollback gate                  │
├────────────────┼──────────────────────────────────────────────────────────────────┼───────────────────────────────────────────────────────────────┤
│ 0 — plumbing   │ Add a shared Rust stdio sidecar harness. Build a Windows release │ Planned: Code/package.json, Code/main.js, a new               │
│ only           │ binary and implement hello. NDJSON request:                      │ Code/services/rustBackend/sidecar.js, a new                   │
│                │ {v:1,id,method:"hello",payload:{}}; response:                    │ Code/scripts/build-rust-backend.mjs, and a new Rust crate     │
│                │ {v:1,id,ok:true,result:{backend:"rust",protocol:1}} or           │ under Code/rust-backend/. Add a build:rust-backend script and │
│                │ {v:1,id,ok:false,error:{code,message,retryable}}. Reserve stdout │ build hook; bundle only the release executable as             │
│                │ for protocol, stderr for logs. Add startup/readiness timeout,    │ extraResources. Gate: installer launches the app with flag    │
│                │ per-request timeout, pending-request rejection on exit, graceful │ off and is behaviorally unchanged; with flag on, hello        │
│                │ shutdown, and no auto-restart loop without bounded backoff.      │ succeeds; test missing binary, malformed response, timeout,   │
│                │ Unary; no cancellation needed for hello. Flag defaults off, e.g. │ exit, and clean shutdown. Rollback: flag off/remove build     │
│                │ HELPERTOOL_RUST_BACKEND=1; renderer/preload unchanged.           │ hook; no DB/data changes.                                     │
├────────────────┼──────────────────────────────────────────────────────────────────┼───────────────────────────────────────────────────────────────┤
│ 1 — Project    │ Route projectInspector:inspect and projectInspector:scanApi      │ "scanApi",options:{}}`; response preserves the current object │
│ Inspector      │ through Rust only when HELPERTOOL_RUST_PROJECT_INSPECTOR=1.      │ keys and success/error shape. Unary JSON; no progress unless  │
│ scans          │ Request `{repoPath,operation:"inspect"                           │ the current API gains it. Add request ID, cancellation on     │
│                │                                                                  │ caller destruction/timeout, and explicit structured error     │
│                │                                                                  │ codes.                                                        │
├────────────────┼──────────────────────────────────────────────────────────────────┼───────────────────────────────────────────────────────────────┤
│ 2 — IDE search │ Keep ide:searchStart, ide:searchCancel, ide:searchWarm, and      │ Planned: Code/ipc/ide_ipc.js routing adapter; retain Node     │
│                │ ide:searchBatch. Rust sidecar is long-lived to own corpus/cache  │ implementation as fallback; Rust search module. Gate: exact   │
│                │ and searches. Start request includes                             │ result ordering/caps, fuzzy scores, snippets/highlight        │
│                │ {id,root,query,mode,exts,invalidate}; events carry               │ offsets, case/Unicode behavior, hidden/ignored dirs, binary   │
│                │ {id,seq,results,phase,scanned,progress,done,truncated,ms};       │ files, cache freshness, cancellation, empty/short query, and  │
│                │ cancel is {method:"ide.search.cancel",payload:{id}}. Stream      │ repeated searches. Explicitly verify UTF-16 column/highlight  │
│                │ batches; final result/error is explicit.                         │ compatibility with JS. Measure sidecar + JSON overhead versus │
│                │                                                                  │ main-thread latency. Rollback: flag off; no persistent data   │
│                │                                                                  │ migration.                                                    │
├────────────────┼──────────────────────────────────────────────────────────────────┼───────────────────────────────────────────────────────────────┤
│ 3 — Graphify   │ Move the read-only detectChanges/content-hash calculation behind │ "detectChangesSimple"}`; Rust reads the existing              │
│ change         │ HELPERTOOL_RUST_GRAPHIFY_HASH=1. Unary request                   │ symbols/hash/graph files and returns the current field names  │
│ detection      │ `{repoPath,operation:"detectChanges"                             │ and file lists. No write in the first version; existing Node  │
│                │                                                                  │ write path remains authoritative.                             │
├────────────────┼──────────────────────────────────────────────────────────────────┼───────────────────────────────────────────────────────────────┤
│ 4 — Indexer    │ Only schedule after measurements show indexer time matters. Keep │ Planned: Code/ipc/symbolIndex_ipc.js,                         │
│ parser/scanner │ the current indexer DB schema and owner. Initially Rust reads    │ Code/indexer-service/indexer.js, and potentially              │
│ (conditional)  │ repo paths and emits per-file parse/hash records in sequenced    │ Code/ipc/indexerProxy.js; retain current Node parser/service  │
│                │ batches; Node remains responsible for existing SQL.js writes.    │ path. Gate: compare full file lists, hashes, symbols/imports  │
│                │ Long-lived sidecar, streaming output and progress; errors are    │ and resolution results for each supported language,           │
│                │ per-file plus a final job status.                                │ incremental/dirty reindex, .docignore, oversized files,       │
│                │ HELPERTOOL_RUST_INDEXER_PARSE=1.                                 │ malformed source, and interrupted runs. Confirm no partial DB │
│                │                                                                  │ commits on cancellation. Measure end-to-end including JSON    │
│                │                                                                  │ transport; if serialization erases the gain, stop here.       │
│                │                                                                  │ Rollback: flag off and Node indexer remains authoritative.    │
├────────────────┼──────────────────────────────────────────────────────────────────┼───────────────────────────────────────────────────────────────┤
│ 5 — Codebase   │ Move only if profiling shows the main-thread graph builder is    │ Planned: adapter in Code/ipc/codebaseMap_ipc.js; retain       │
│ map/flow graph │ materially slow. Unary request with repo path and operation;     │ Code/database/codebaseMap.js and codebaseFlow.js as           │
│ (conditional)  │ sidecar reads the existing index JSON and returns the same       │ fallback/oracle; Rust graph module. Gate: exact node/edge     │
│                │ map/flow object. If outputs prove large, stream ordered chunks   │ IDs, order, imports/resolution, summary text,                 │
│                │ rather than one unbounded line, but preserve final assembled IPC │ empty/missing-index errors, and large-output behavior.        │
│                │ response.                                                        │ Compare serialization costs and UI load time. Rollback: flag  │
│                │                                                                  │ off.                                                          │
└────────────────┴──────────────────────────────────────────────────────────────────┴───────────────────────────────────────────────────────────────┘

5. Windows packaging plan

• Add a release build step to the existing pipeline without replacing the current crawler hook. For the current Windows installer, build a Windows MSVC-target executable using the configured Rust toolchain; fail the build if the expected artifact is absent.
• Add the executable as an extraResources item, e.g. from: rust-backend/target/release/helper-backend.exe, to: rust-backend. Resolve it from process.resourcesPath in packaged builds and from the build output in development. Never try to launch an executable inside app.asar.
• Because files currently includes **/*, exclude Rust source/build output from app files and explicitly include only the executable as a resource. This avoids shipping Cargo sources and duplicate binaries.
• Authenticode-sign the Rust executable with the same publisher identity used for the app/installer, and sign the installer as well. The current manifest has no explicit signing configuration, so signing must be added to the release pipeline and verified in the actual installed output.
• Test clean Windows installs, upgrades, uninstall, paths with spaces/non-ASCII characters, absent/corrupt sidecar, and AV/SmartScreen behavior. A standalone spawned executable has more AV/SmartScreen friction than an in-process addon; signing and reproducible release artifacts reduce but do not remove that risk.
• An N-API alternative would require packaging a .node file outside/through asar rules and validating it against the Electron-bundled Node-API/ABI. With npmRebuild:false, the build must explicitly produce compatible artifacts; do not assume ordinary Node prebuilds work in Electron.

6. Open questions

1. Which workload is the primary pain point, and what repo sizes and latency/blocking measurements do you have?
2. Is the first Rust release Windows x64 only, or must it support ARM64/other desktop targets?
3. Is a Rust toolchain available on the release/build machine, and can the project add a pinned toolchain plus reproducible build/signing steps?
4. Should rollout flags be environment-only for internal testing, or persisted as hidden app config for staged release?
5. For indexing, is preserving the current SQL.js DB schema a hard requirement, or could a later, separately planned batch migrate ownership to a Rust SQLite backend