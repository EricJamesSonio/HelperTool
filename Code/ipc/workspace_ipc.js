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

    function mergeById(existing, incoming) {
        const map = new Map();
        const noId = [];
        existing.forEach((item) => {
            if (!item || item.id === undefined || item.id === null) {
                if (item) noId.push(item);
                return;
            }
            map.set(String(item.id), item);
        });
        let added = 0;
        incoming.forEach((item) => {
            if (!item || item.id === undefined || item.id === null) return;
            const key = String(item.id);
            if (!map.has(key)) added++;
            map.set(key, item);
        });
        return { list: noId.concat(Array.from(map.values())), added };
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

            const backup = {
                app: BACKUP_APP_ID,
                version: BACKUP_VERSION,
                exportedAt: new Date().toISOString(),
                workspace: {
                    projects:   asArray(workspace.projects),
                    workers:    asArray(workspace.workers),
                    tickets:    asArray(workspace.tickets),
                    globalLogs: asArray(workspace.globalLogs),
                },
                secrets: {
                    passwordHash: secretsFile.passwordHash || null,
                    secrets:      asArray(secretsFile.secrets),
                },
                notes,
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
            const projects = mergeById(asArray(currentWs.projects), asArray(incomingWs.projects));
            const workers = mergeById(asArray(currentWs.workers), asArray(incomingWs.workers));
            const tickets = mergeById(asArray(currentWs.tickets), asArray(incomingWs.tickets));
            const logs = mergeById(asArray(currentWs.globalLogs), asArray(incomingWs.globalLogs));
            await writeWorkspaceFile({
                projects:   projects.list,
                workers:    workers.list,
                tickets:    tickets.list,
                globalLogs: sortByTimestampDesc(logs.list),
            });

            const incomingSecrets = backup.secrets || {};
            const currentSecrets = await readSecretsFile();
            const secretList = asArray(currentSecrets.secrets);
            let secretsAdded = 0;
            asArray(incomingSecrets.secrets).forEach((s) => {
                if (!s || typeof s.name !== 'string' || typeof s.value !== 'string') return;
                const sameId = secretList.some((x) => x && x.id === s.id);
                const sameContent = secretList.some((x) => x && x.name === s.name && x.value === s.value);
                if (sameId || sameContent) return;
                secretList.push({ id: s.id || Date.now().toString() + secretsAdded, name: s.name, value: s.value });
                secretsAdded++;
            });
            secretList.sort((a, b) => String(a.name).localeCompare(String(b.name)));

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
            const notes = mergeById(currentNotes, asArray(backup.notes));
            await writeNotesFile(notes.list);

            return {
                ok: true,
                added: {
                    projects: projects.added,
                    workers:  workers.added,
                    tickets:  tickets.added,
                    secrets:  secretsAdded,
                    notes:    notes.added,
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