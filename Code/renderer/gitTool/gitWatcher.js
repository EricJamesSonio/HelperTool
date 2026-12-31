export function installGitWatcher(handler) {
  let activeRepo = null;
  let onUpdate = null;
  let running = null;
  let pending = false;
  let busy = 0;

  const snapshot = () => JSON.stringify([
    handler.currentBranch,
    handler.gitManager.workingTreeFiles.map((f) => [f.file, f.status]),
    handler.gitManager.stagedFiles.map((f) => [f.file, f.status]),
  ]);

  const isVisible = () => !!document.getElementById('gitToolPanel')?.classList.contains('open');

  const refresh = () => {
    pending = true;
    if (running || busy) return;
    running = (async () => {
      while (pending && !busy && activeRepo) {
        pending = false;
        const before = snapshot();
        const result = await handler.getStatus();
        if (activeRepo && !result?.error && snapshot() !== before && onUpdate) {
          onUpdate(handler.getState());
        }
      }
    })()
      .catch((err) => console.warn('[GitWatcher] refresh failed:', err))
      .finally(() => {
        running = null;
      });
  };

  for (const name of ['createCommit', 'commitAllGroups']) {
    const original = handler[name].bind(handler);
    handler[name] = async (...args) => {
      busy += 1;
      try {
        if (running) await running;
        return await original(...args);
      } finally {
        busy -= 1;
        if (!busy && pending) refresh();
      }
    };
  }

  handler.startWatching = (repoPath, callback) => {
    if (!handler.ipc?.watch) return;
    handler.repoPath = repoPath;
    activeRepo = repoPath;
    onUpdate = callback;
    handler.ipc.watch(repoPath, (data) => {
      for (const item of data.files || []) {
        handler._fileTimestamps.set(item.file, item.modifiedAt);
      }
      if (data.refs) handler._invalidateViews();
      if (isVisible()) refresh();
    });
  };

  handler.stopWatching = () => {
    const wasWatching = !!activeRepo;
    activeRepo = null;
    onUpdate = null;
    pending = false;
    handler._fileTimestamps.clear();
    if (wasWatching) handler.ipc?.unwatch?.(handler.repoPath);
  };
}