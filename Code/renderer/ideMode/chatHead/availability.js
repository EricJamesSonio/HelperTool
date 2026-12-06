const TTL_MS = 4000;
const cache = new Map();

function sepOf(repo) {
  return repo.indexOf('\\') !== -1 ? '\\' : '/';
}

export function resetAvailability() {
  cache.clear();
}

async function folderExists(repo, folder) {
  const key = repo + '\u0000' + folder;
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at < TTL_MS) return hit.ok;
  const sep = sepOf(repo);
  const base = repo.replace(/[\\/]+$/, '');
  const full = base + sep + folder.split('/').join(sep);
  let ok = false;
  try {
    const res = await window.ideAPI.readDir(full);
    ok = !!(res && res.success);
  } catch (_) {
    ok = false;
  }
  cache.set(key, { ok, at: now });
  return ok;
}

export async function checkFunctions(repo, fns) {
  const out = new Map();
  for (const fn of fns) {
    const folders = Array.isArray(fn.folders) ? fn.folders : [];
    if (!repo || !folders.length || !window.ideAPI) {
      out.set(fn.id, { ok: true, found: folders.slice(), missing: [] });
      continue;
    }
    const flags = await Promise.all(folders.map((f) => folderExists(repo, f)));
    const found = folders.filter((f, i) => flags[i]);
    const missing = folders.filter((f, i) => !flags[i]);
    out.set(fn.id, { ok: found.length > 0, found, missing });
  }
  return out;
}