const { ipcMain, dialog, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const BACKUP_APP_ID = 'codeswamp-backup';
const BACKUP_VERSION = 1;

/**
 * @param {{ app }} deps
 */
function register({ app }) {

    function getWorkspacePath() {
        return path.join(app.getPath('userData'), 'workspace.json');
    }

    function getSecretsPath() {
        return path.join(app.getPath('userData'), 'secrets.json');
    }

    function getNotesPath() {
        return path.join(app.getPath('userData'), 'notes.json');
    }

    function emptyWorkspace() {
        return { projects: [], workers: [], tickets: [], globalLogs: [] };
    }

    async function readWorkspaceFile() {
        const p = getWorkspacePath();
        if (!fs.existsSync(p)) return emptyWorkspace();
        try {
            return JSON.parse(await fs.promises.readFile(p, 'utf-8'));
        } catch {
            return emptyWorkspace();
        }
    }

    async function writeWorkspaceFile(data) {
        await fs.promises.writeFile(getWorkspacePath(), JSON.stringify(data, null, 2), 'utf-8');
    }

    async function readSecretsFile() {
        const p = getSecretsPath();
        if (!fs.existsSync(p)) return { passwordHash: null, secrets: [] };
        try {
            return JSON.parse(await fs.promises.readFile(p, 'utf-8'));
        } catch {
            return { passwordHash: null, secrets: [] };
        }
    }

    async function writeSecretsFile(data) {
        await fs.promises.writeFile(getSecretsPath(), JSON.stringify(data, null, 2), 'utf-8');
    }

    async function readNotesFile() {
        const p = getNotesPath();
        if (!fs.existsSync(p)) return [];
        try {
            const parsed = JSON.parse(await fs.promises.readFile(p, 'utf-8'));
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }

    async function writeNotesFile(notes) {
        const p = getNotesPath();
        const tmp = p + '.tmp';
        await fs.promises.writeFile(tmp, JSON.stringify(notes), 'utf-8');
        await fs.promises.rename(tmp, p);
    }

    function asArray(value) {
        return Array.isArray(value) ? value : [];
    }

    function normalizeText(value) {
        return typeof value === 'string' ? value.trim().toLowerCase() : '';
    }

    function normalizePath(value) {
        return typeof value === 'string'
            ? value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
            : '';
    }

    function stableStringify(value) {
        if (value === null || typeof value !== 'object') return JSON.stringify(value);
        if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
        return '{' + Object.keys(value).sort()
            .map((key) => JSON.stringify(key) + ':' + stableStringify(value[key]))
            .join(',') + '}';
    }

    function contentKey(item) {
        if (!item || typeof item !== 'object') return '';
        const copy = { ...item };
        delete copy.id;
        return stableStringify(copy);
    }

    const IDENTITY_KEYS = {
        projects: (item) => {
            const repo = normalizePath(item.repoPath);
            if (repo) return ['repo:' + repo];
            const title = normalizeText(item.title);
            return title ? ['title:' + title] : [];
        },
        workers: (item) => {
            const name = normalizeText(item.name);
            return name ? ['name:' + name] : [];
        },
        tickets: (item) => {
            const title = normalizeText(item.title);
            return item.projectId && title ? ['ticket:' + item.projectId + ':' + title] : [];
        },
        globalLogs: () => [],
        secrets: (item) => {
            const name = normalizeText(item.name);
            return name ? ['name:' + name] : [];
        },
        notes: () => [],
    };

    function mergeCollection(existing, incoming, kind) {
        const identityKeys = IDENTITY_KEYS[kind] || (() => []);
        const list = [];
        const idIndex = new Map();
        const keyIndex = new Map();
        const contentIndex = new Map();
        const stats = { added: 0, updated: 0, skipped: 0 };
        let seq = 0;

        const makeId = () => 'imported-' + Date.now() + '-' + (++seq);

        function unindex(item, idx) {
            if (!item) return;
            if (item.id !== undefined && item.id !== null) {
                const idKey = String(item.id);
                if (idIndex.get(idKey) === idx) idIndex.delete(idKey);
            }
            identityKeys(item).forEach((key) => {
                if (keyIndex.get(key) === idx) keyIndex.delete(key);
            });
            const ck = contentKey(item);
            if (contentIndex.get(ck) === idx) contentIndex.delete(ck);
        }

        function index(item, idx) {
            if (item.id !== undefined && item.id !== null) idIndex.set(String(item.id), idx);
            identityKeys(item).forEach((key) => {
                if (!keyIndex.has(key)) keyIndex.set(key, idx);
            });
            contentIndex.set(contentKey(item), idx);
        }

        function findByKey(item) {
            if (item.id !== undefined && item.id !== null) {
                const byId = idIndex.get(String(item.id));
                if (byId !== undefined) return byId;
            }
            for (const key of identityKeys(item)) {
                if (keyIndex.has(key)) return keyIndex.get(key);
            }
            return undefined;
        }

        function withId(item) {
            if (item.id !== undefined && item.id !== null && item.id !== '') return item;
            return { ...item, id: makeId() };
        }

        existing.forEach((item) => {
            if (!item || typeof item !== 'object') return;
            if (findByKey(item) !== undefined || contentIndex.has(contentKey(item))) return;
            const entry = withId(item);
            const idx = list.length;
            list.push(entry);
            index(entry, idx);
        });

        incoming.forEach((raw) => {
            if (!raw || typeof raw !== 'object') return;
            const idx = findByKey(raw);
            if (idx !== undefined) {
                const prev = list[idx];
                if (contentKey(prev) === contentKey(raw)) {
                    stats.skipped++;
                    return;
                }
                const merged = { ...raw };
                if (prev.id !== undefined && prev.id !== null && prev.id !== '') merged.id = prev.id;
                const entry = withId(merged);
                unindex(prev, idx);
                list[idx] = entry;
                index(entry, idx);
                stats.updated++;
                return;
            }
            if (contentIndex.has(contentKey(raw))) {
                stats.skipped++;
                return;
            }
            const entry = withId(raw);
            const newIdx = list.length;
            list.push(entry);
            index(entry, newIdx);
            stats.added++;
        });

        return { list, ...stats };
    }

    function isValidSecret(item) {
        return !!item && typeof item === 'object'
            && typeof item.name === 'string' && typeof item.value === 'string';
    }

    function sortByTimestampDesc(list) {
        return list.sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
    }

    function getParentWindow() {
        return BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0] || undefined;
    }

    ipcMain.handle('workspaceGetAll', async () => {
        try {
            return await readWorkspaceFile();
        } catch (err) {
            console.error('[IPC] workspaceGetAll error:', err);
            return emptyWorkspace();
        }
    });

    ipcMain.handle('workspaceSaveAll', async (event, data) => {
        try {
            if (!data || typeof data !== 'object') throw new Error('Invalid data');
            const validated = {
                projects:   Array.isArray(data.projects)    ? data.projects   : [],
                workers:    Array.isArray(data.workers)      ? data.workers    : [],
                tickets:    Array.isArray(data.tickets)      ? data.tickets    : [],
                globalLogs: Array.isArray(data.globalLogs)   ? data.globalLogs : [],
            };
            await writeWorkspaceFile(validated);
            return true;
        } catch (err) {
            console.error('[IPC] workspaceSaveAll error:', err);
            return false;
        }
    });

    ipcMain.handle('workspaceExportBackup', async () => {
        try {
            const stamp = new Date().toISOString().slice(0, 10);
            const result = await dialog.showSaveDialog(getParentWindow(), {
                title: 'Export workspace backup',
                defaultPath: 'codeswamp-backup-' + stamp + '.json',
                filters: [{ name: 'Backup', extensions: ['json'] }],
            });
            if (result.canceled || !result.filePath) return { ok: false, canceled: true };

            const workspace = await readWorkspaceFile();
            const secretsFile = await readSecretsFile();
            const notes = await readNotesFile();

            const cleanProjects = mergeCollection(asArray(workspace.projects), [], 'projects').list;
            const cleanWorkers  = mergeCollection(asArray(workspace.workers), [], 'workers').list;
            const cleanTickets  = mergeCollection(asArray(workspace.tickets), [], 'tickets').list;
            const cleanLogs     = sortByTimestampDesc(mergeCollection(asArray(workspace.globalLogs), [], 'globalLogs').list);
            const cleanSecrets  = mergeCollection(asArray(secretsFile.secrets).filter(isValidSecret), [], 'secrets').list;
            const cleanNotes    = mergeCollection(notes, [], 'notes').list;

            const backup = {
                app: BACKUP_APP_ID,
                version: BACKUP_VERSION,
                exportedAt: new Date().toISOString(),
                workspace: {
                    projects:   cleanProjects,
                    workers:    cleanWorkers,
                    tickets:    cleanTickets,
                    globalLogs: cleanLogs,
                },
                secrets: {
                    passwordHash: secretsFile.passwordHash || null,
                    secrets:      cleanSecrets,
                },
                notes: cleanNotes,
            };

            await fs.promises.writeFile(result.filePath, JSON.stringify(backup, null, 2), 'utf-8');
            return {
                ok: true,
                filePath: result.filePath,
                counts: {
                    projects: backup.workspace.projects.length,
                    workers:  backup.workspace.workers.length,
                    tickets:  backup.workspace.tickets.length,
                    secrets:  backup.secrets.secrets.length,
                    notes:    backup.notes.length,
                },
            };
        } catch (err) {
            console.error('[IPC] workspaceExportBackup error:', err);
            return { ok: false, error: err.message };
        }
    });

    ipcMain.handle('workspaceImportBackup', async () => {
        try {
            const result = await dialog.showOpenDialog(getParentWindow(), {
                title: 'Import workspace backup',
                properties: ['openFile'],
                filters: [{ name: 'Backup', extensions: ['json'] }],
            });
            if (result.canceled || !result.filePaths || !result.filePaths.length) {
                return { ok: false, canceled: true };
            }

            let backup;
            try {
                backup = JSON.parse(await fs.promises.readFile(result.filePaths[0], 'utf-8'));
            } catch {
                return { ok: false, error: 'The selected file is not valid JSON.' };
            }
            if (!backup || backup.app !== BACKUP_APP_ID || typeof backup.version !== 'number') {
                return { ok: false, error: 'This is not a backup file exported from this tool.' };
            }

            const incomingWs = backup.workspace || {};
            const currentWs = await readWorkspaceFile();
            const projects = mergeCollection(asArray(currentWs.projects), asArray(incomingWs.projects), 'projects');
            const workers = mergeCollection(asArray(currentWs.workers), asArray(incomingWs.workers), 'workers');
            const tickets = mergeCollection(asArray(currentWs.tickets), asArray(incomingWs.tickets), 'tickets');
            const logs = mergeCollection(asArray(currentWs.globalLogs), asArray(incomingWs.globalLogs), 'globalLogs');
            await writeWorkspaceFile({
                projects:   projects.list,
                workers:    workers.list,
                tickets:    tickets.list,
                globalLogs: sortByTimestampDesc(logs.list),
            });

            const incomingSecrets = backup.secrets || {};
            const currentSecrets = await readSecretsFile();
            const secretMerge = mergeCollection(
                asArray(currentSecrets.secrets).filter(isValidSecret),
                asArray(incomingSecrets.secrets).filter(isValidSecret),
                'secrets',
            );
            const secretList = secretMerge.list;
            secretList.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));

            let passwordAdopted = false;
            let passwordKept = false;
            if (!currentSecrets.passwordHash && incomingSecrets.passwordHash) {
                currentSecrets.passwordHash = incomingSecrets.passwordHash;
                passwordAdopted = true;
            } else if (currentSecrets.passwordHash
                && incomingSecrets.passwordHash
                && currentSecrets.passwordHash !== incomingSecrets.passwordHash) {
                passwordKept = true;
            }
            currentSecrets.secrets = secretList;
            await writeSecretsFile(currentSecrets);

            const currentNotes = await readNotesFile();
            const notes = mergeCollection(currentNotes, asArray(backup.notes), 'notes');
            await writeNotesFile(notes.list);

            const stat = (r) => ({ added: r.added, updated: r.updated, skipped: r.skipped });
            const summary = {
                projects: stat(projects),
                workers:  stat(workers),
                tickets:  stat(tickets),
                secrets:  stat(secretMerge),
                notes:    stat(notes),
            };

            return {
                ok: true,
                summary,
                added: {
                    projects: summary.projects.added,
                    workers:  summary.workers.added,
                    tickets:  summary.tickets.added,
                    secrets:  summary.secrets.added,
                    notes:    summary.notes.added,
                },
                updated: {
                    projects: summary.projects.updated,
                    workers:  summary.workers.updated,
                    tickets:  summary.tickets.updated,
                    secrets:  summary.secrets.updated,
                    notes:    summary.notes.updated,
                },
                skipped: {
                    projects: summary.projects.skipped,
                    workers:  summary.workers.skipped,
                    tickets:  summary.tickets.skipped,
                    secrets:  summary.secrets.skipped,
                    notes:    summary.notes.skipped,
                },
                passwordAdopted,
                passwordKept,
            };
        } catch (err) {
            console.error('[IPC] workspaceImportBackup error:', err);
            return { ok: false, error: err.message };
        }
    });
}

module.exports = { register };