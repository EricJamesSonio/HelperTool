# ES Code Performance Analysis (Phase 1: static)

## Scope and limits
- Static reading only. Nothing has been profiled, so impact ratings are estimates.
- Locations are "file > function". The reviewed sources were pasted without line numbers. Use git grep -n to find them.
- Stack: Electron 44, plain JavaScript renderer (ES modules), sql.js, chokidar 5, web-tree-sitter, xterm.
- Not reviewed: ideDebugScan.js, ideStack.js, ideScope.js, ideGrammarFixes.js, browser-discovery.js, deduplicator.js, the Git tool and most optional tools.

## Findings

### Renderer
| ID | Severity | Category | Location | Problem and evidence |
|---|---|---|---|---|
| R1 | Critical | renderer-blocking | utils/treeView.js > _buildNodeMap | One querySelector per node after rendering. Cost grows with the square of the node count. |
| R2 | Critical | renderer-blocking | utils/treeView.js > _renderListMode, _renderTreeMode | Every node is built in the DOM. Virtual mode exists but is opt-in. |
| R3 | High | renderer-blocking | renderer/searchManager.js > getFlatList, searchTree | The tree is filtered before the cache check. Results are not capped. |
| R4 | High | renderer-blocking / memory | renderer/shortcutMode/levenshtein.js | Allocates a full matrix per call. Search calls it twice for every non-matching node. |
| R5 | High with folder filters | renderer-blocking | renderer/filterManager.js > collectFolders, isInsideFolder | Re-sorts at every recursion level. Ignoring a folder stores all its subfolders, and every node is checked against the whole set. |
| R6 | Critical for large files | renderer-blocking | ideMode/editor.js > render, updateCursor; ideMode/highlight.js > startsInBlock | Each edit splits the whole file, scans from line 0 and resets the minimap cache. |
| R7 | High | renderer-blocking | ideMode/lineMarks.js > compute, align | Line diff on the UI thread after typing stops, with a table of up to 6M cells. |
| R8 | High | renderer-blocking | ideMode/editor.js > syncTransform, curX, updateHs | Layout properties are read right after innerHTML writes. |
| R9 | High | renderer-blocking | ideMode/editor.js > persistNow | Synchronous localStorage write of up to 3M characters of drafts. |
| R10 | High | memory | ideMode/editor.js > histRecord | Up to 400 full-text undo snapshots per tab. |
| R11 | Medium | renderer-blocking | ideMode/explorer.js, ideMode/diffPane.js | No virtualization. |

### Main process
| ID | Severity | Category | Location | Problem and evidence |
|---|---|---|---|---|
| M1 | High | main-blocking | database/db.js, errorCopDb.js, chatDb.js > Proxy, _flush | Reads mark the database dirty. export() of the whole database is synchronous. Only the file write uses a worker. |
| M2 | High | main-blocking | ipc/error_cop_ipc.js > register; error-storage.js > cleanupStaleSessions | Runs every 60 s, marks all running sessions ended, then saves. This exports the database even when idle. It is also a functional bug. |
| M3 | High | main-blocking | terminal/error-cop/error-detector.js > processLine | One SQL UPDATE per terminal output line. |
| M4 | High, needs profiling | main-blocking | ipc/ideExt_ipc.js > ideExt:diagnose; services/ideDiagnostics.js | Parsing and regex lints run in the main process after each typing pause. Files up to 450,000 characters are parsed, sometimes repeatedly. |
| M5 | High | main-blocking / memory | ipc/ide_ipc.js > getEntry, runSearch, scanNear | Code search runs in the main process with a warm text cache and no per-file size limit. |
| M6 | High | main-blocking / IPC | ipc/repo_ipc.js > getFolderTree | The whole tree is deserialized, stringified to disk and sent to the renderer. |
| M7 | Medium | main-blocking | ipc/profile.js > _flushSaveBatch | File saves write activity rows and then trigger an export of the main database. |
| M8 | Medium | main-blocking | database/symbolsJsonLoader.js > _read; database/changeDetector.js | Synchronous file reads and JSON parsing. |
| M9 | Medium | IPC / renderer | terminal/error-cop/notification-service.js > notifyNewError | Two messages per error, including repeats, with the full unclipped block text. |
| M10 | Low | main-blocking | ipc/dbInspector_ipc.js > scan, refreshSnapshot | Schema rows are inserted synchronously. Only on user action. |

### File watching
| ID | Severity | Location | Problem and evidence |
|---|---|---|---|
| W1 | High | renderer/app_manager/repoManager.js > focus listener; worker-service/tasks/folderTree.js | Window focus re-walks the whole repo. folderTree has no default ignores. |
| W2 | Critical if active, likely dormant | indexer/watcher.js > createWatcher | chokidar 5 ignores glob strings, so node_modules is not excluded. |
| W3 | Medium | indexer/watcher.js; ipc/symbolIndex_ipc.js | No debounce and no error callback, so watch limit errors are silent. |
| W4 | Medium | ipc/profile.js > _startWatcher | Up to 6 recursive watchers. venv and __pycache__ are not ignored. |

### Startup and bundle
| ID | Severity | Location | Problem and evidence |
|---|---|---|---|
| S1 | Medium | main.js > whenReady blocks | About 15 IPC modules load outside the tiering and feature gates. |
| S2 | Medium | main.js > dbPromise | Three databases load at boot. |
| S3 | Medium | renderer/app.js, renderer/index.html | About 60 stylesheets, and the overlay waits for them. bundle.css is built but never linked. |
| S4 | Medium | renderer/ideMode/index.js | IDE modules and CSS load even when IDE mode is off. |
| S5 | Medium | app_manager/toolsManager.js > _lazyInitTools, handleRepoChange | Enabled tools load after boot. The Git tool rebuilds on every repo switch. |
| S6 | Medium, needs testing | main.js > num-raster-threads | Rasterization is limited to one thread. |

## Top 5 root causes
1. Main file tree and search (R1-R5). Clear cost in the code, felt on large repos.
2. Editor work that grows with file size (R6-R10). Most direct cause of sluggish typing in IDE mode.
3. Synchronous main-process work (M1-M5). Stalls input and IPC.
4. Full tree re-walk on window focus (W1, M6). Lag after switching windows.
5. Eager startup loading (S1-S5).

## Functional bugs found on the way
- Running sessions are marked ended every 60 s (M2).
- ipc/indexerProxy.js > _send: index:start uses a 30 s timeout, so large repos can report failure while indexing continues.
- indexer/watcher.js looks the repo up in the main database, but the proxy path saves it only in the indexer database.
- sql.js export() likely drops PRAGMA foreign_keys=ON after the first save. Verify.
- error-parser.js: the HTTP status rule is unreachable unless the line also matches the pre-filter.
- ipc/profile.js > register may run before the database is ready. Verify in the startup log.

## Security notes (not performance)
- read-file and write-file accept any path.
- dbInspector password storage falls back to plain base64 when encryption is unavailable.

## Not worth your time yet
- Terminal output is already batched to the renderer.
- The editor highlights only visible lines and the minimap draws in chunks.
- setFrameRate calls only affect offscreen rendering.
- Heavy packages in package.json are not evidence of lag unless loaded at startup.