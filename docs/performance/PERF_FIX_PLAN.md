# ES Code Performance Fix Plan

Finding IDs refer to PERF_ANALYSIS.md. Effort: S (hours), M (1-2 days), L (several days).

## F0. Make measurements visible (S)
utils/log.js hides [Perf] and [DB] log lines. Add both to ALLOWED_LOG, then record baselines (see Measurement plan).

## Phase A: quick wins

| Fix | Findings | Effort | Impact | Files |
|---|---|---|---|---|
| F1 Stop the 60 s cleanup | M2 | S | High | ipc/error_cop_ipc.js |
| F2 Build the node map while rendering | R1 | S | High | utils/treeView.js |
| F3 Cheaper search | R3, R4 | S | High | renderer/searchManager.js |
| F4 Cheaper folder filtering | R5 | S | Medium | renderer/filterManager.js |
| F5 Default tree ignores and calmer focus sync | W1, M6 | S | High | folderTree.js, fileOps.js, repoManager.js |
| F6 Count terminal lines in memory | M3 | S | High | error-detector.js, error-parser.js, error-storage.js |
| F7 Fix watcher ignores | W2, W3 | S | High | indexer/watcher.js |
| F8 Test raster threads | S6 | S | Unknown | main.js |

### F1
Delete the setInterval that calls cleanupStaleSessions. main.js already calls it once at startup.

### F2
In both render functions, create a Map before createNode, add each wrapper inside createNode, and remove _buildNodeMap.

    nodeMap.set(normPath(node.path), wrapper);
    container._treeNodeMap = nodeMap;

### F3
Return the cache before filtering. displayTree already clears it, but move that call above the ide-mode early return.

    if (_flatListCache) return _flatListCache;

Run Levenshtein on names only and skip impossible lengths:

    if (Math.abs(q.length - n.length) > Math.max(q.length, n.length) / 2) return 0;

Render at most 50 results. Behavior change: fuzzy matching on full paths is dropped.

### F4
Sort folders once, after recursion. Replace the set scan with an ancestor walk:

    function isInsideFolder(nodePath, folderPathSet) {
      let current = nodePath;
      while (current) {
        if (folderPathSet.has(current)) return true;
        const cut = Math.max(current.lastIndexOf('/'), current.lastIndexOf('\\'));
        if (cut <= 0) return false;
        current = current.slice(0, cut);
      }
      return false;
    }

### F5
Skip node_modules, .git, .next, dist, build, coverage and __pycache__ in both tree walkers. Behavior change: they disappear from the main tree. The IDE explorer still shows them.
In the focus listener, return early in IDE mode and raise the 5 s gap to 30 s.

### F6
Increment a counter per line. Write it with one "total_lines + ?" update on a timer and at session end.
In both pre-filters, anchor the stack frame pattern to the line start (^at\s instead of at\s).

### F7
chokidar 5 needs a function:

    const SKIP = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'coverage', '__pycache__', 'venv', '.venv', 'target']);
    ignored: (p) => path.relative(repoPath, p).split(/[\\/]/).some((part) => SKIP.has(part)),

Batch dirty events with a short debounce and pass an error callback. Apply this before fixing the repo lookup that keeps the watcher dormant.

### F8
Remove the num-raster-threads switch and compare scroll and typing traces. Keep the change only if it measures better.

## Phase B: editor

| Fix | Findings | Effort | Impact | Change |
|---|---|---|---|---|
| F9 | R6 | M | High | Cache line starts and block comment state. Update from the edited line only. |
| F10 | R8 | M | Medium | Measure widths once per frame, before DOM writes. |
| F11 | R7 | M | High | Move the line diff to a Web Worker. |
| F12 | R9 | S | Medium | Lengthen the save delay and store drafts per tab. |
| F13 | R10 | S | Memory | Cap undo history by total characters as well as entry count. |

## Phase C: main process

| Fix | Findings | Effort | Impact | Change |
|---|---|---|---|---|
| F14 | M1, M7 | M | High | Mark dirty only on writes, including COMMIT. Review every save() caller and every prepared-statement write first, or data can be lost. |
| F15 | M4 | M | High | Run diagnostics in a utility process. |
| F16 | M5 | M | High | Run code search in a worker and add a per-file size limit. |
| F17 | M9 | S | Medium | Clip message text and throttle notifications. |
| F18 | M8 | S | Medium | Read symbols.json asynchronously or in the worker. |

## Phase D: scale and startup

| Fix | Findings | Effort | Impact | Change |
|---|---|---|---|---|
| F19 | R2 | L | High on large repos | Virtualize the tree by default. First match list mode behavior: expansion, selection and double-click. |
| F20 | S1, S5 | M | Startup | Gate and defer IPC modules and tools. |
| F21 | S3, S4 | M | Startup | Fix the CSS list in build-css.mjs, link the bundle, and load IDE modules only when used. |
| F22 | S2 | M | Startup, memory | Open the Error Cop and chat databases on first use. |

## Measurement plan
Use the same repo and steps before and after. Keep the Performance Tracker closed while measuring.

| Fixes | Scenario | Metric |
|---|---|---|
| F1, F14 | Idle for 5 minutes with a terminal open | Main-thread tasks, database file write times |
| F2, F19 | Open the largest repo | Longest renderer task, DOM node count |
| F3, F4 | Type in file search, open the folder panel | Long tasks per keystroke |
| F5 | Alt-tab back to the app | Time until idle, getFolderTree time |
| F6, F17 | Run a noisy command while typing | Main-thread blocking time |
| F7 | Switch branches with indexing on | CPU and message count |
| F9-F13 | Type in a 3,000+ line file | Scripting and layout time per keystroke, heap size |
| F15, F16 | Pause after typing, search the codebase | Longest main-process task |
| F20-F22 | Cold start, 3 runs | startup:critical-path, init:total, boot toast |

## Capture commands
- Main process: npx electron --inspect=9229 . then open chrome://inspect
- Renderer: Ctrl+Shift+I, Performance and Memory tabs
- Startup: npx electron . --trace-startup=* --trace-startup-duration=30 --trace-startup-file=startup.json

## Suggested order
F0, F1, F2, F3, F4, F6, F5, F7, F8, then Phase B, C and D. Commit each fix separately so results can be compared.