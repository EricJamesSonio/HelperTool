'use strict';

const fs = require('fs');
const path = require('path');

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_SCAN = 50000;
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', 'vendor']);

function normalizeRel(rel) {
    return String(rel || '').replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
}

function cleanName(name) {
    return String(name).replace(/[. ]+$/, '').toLowerCase();
}

function isProtected(parts) {
    if (parts.some((p) => cleanName(p) === '.git')) return true;
    const name = cleanName(parts[parts.length - 1] || '');
    if (name === 'credentials.json' || name === 'gmail-store.json') return true;
    if (/\.(pem|key)$/.test(name)) return true;
    return /^\.env($|\.)/.test(name) && !/\.(example|sample|template)$/.test(name);
}

function safeFile(basePath, rel) {
    const root = path.resolve(basePath);
    const abs = path.resolve(root, normalizeRel(rel));
    if (!abs.startsWith(root + path.sep)) return null;
    if (isProtected(path.relative(root, abs).split(path.sep))) return null;
    if (!fs.existsSync(abs)) return abs;
    try {
        const realRoot = fs.realpathSync(root);
        const realAbs = path.join(fs.realpathSync(path.dirname(abs)), path.basename(abs));
        if (!realAbs.startsWith(realRoot + path.sep)) return null;
        if (isProtected(path.relative(realRoot, realAbs).split(path.sep))) return null;
    } catch (_) {
        return null;
    }
    return abs;
}

function isFile(abs) {
    try {
        return !!abs && fs.lstatSync(abs).isFile();
    } catch (_) {
        return false;
    }
}

function readForDelete(abs) {
    if (!isFile(abs)) return { existed: false, content: '', big: false };
    try {
        if (fs.statSync(abs).size > MAX_BYTES) return { existed: true, content: null, big: true };
        const buf = fs.readFileSync(abs);
        const text = buf.toString('utf-8');
        if (!Buffer.from(text, 'utf-8').equals(buf)) return { existed: true, content: null, big: true };
        return { existed: true, content: text, big: false };
    } catch (_) {
        return { existed: true, content: null, big: true };
    }
}

function findBySuffix(basePath, rel) {
    const root = path.resolve(basePath);
    const suffix = '/' + rel.toLowerCase();
    const matches = [];
    const queue = [''];
    let scanned = 0;
    while (queue.length) {
        if (scanned >= MAX_SCAN) return [];
        const dir = queue.shift();
        let items = [];
        try {
            items = fs.readdirSync(path.join(root, dir), { withFileTypes: true });
        } catch (_) {
            continue;
        }
        for (const item of items) {
            scanned += 1;
            const child = dir ? dir + '/' + item.name : item.name;
            if (item.isDirectory()) {
                if (!SKIP_DIRS.has(item.name)) queue.push(child);
            } else if (item.isFile() && ('/' + child.toLowerCase()).endsWith(suffix)) {
                matches.push(child);
            }
        }
    }
    return matches;
}

function previewOne(basePath, relPath) {
    const rel = normalizeRel(relPath);
    const direct = safeFile(basePath, rel);
    let resolved = rel;
    let matches = [];
    const partial = direct !== null
        && !isFile(direct)
        && rel.includes('/')
        && !fs.existsSync(path.join(basePath, rel.split('/')[0]));
    if (partial) {
        matches = findBySuffix(basePath, rel);
        if (matches.length === 1) resolved = matches[0];
    }
    const abs = safeFile(basePath, resolved);
    const state = readForDelete(abs);
    return {
        relPath: relPath,
        resolved: resolved,
        exists: state.existed,
        content: state.content || '',
        restorable: !state.big,
        refused: abs === null,
        matches: matches,
    };
}

function preview(basePath, relPaths) {
    return { items: relPaths.map((rel) => previewOne(basePath, rel)) };
}

function removeFile(basePath, rel) {
    const abs = safeFile(basePath, rel);
    if (!abs) return 'Path is protected or outside the repo.';
    if (!isFile(abs)) return 'File not found.';
    try {
        fs.unlinkSync(abs);
        return '';
    } catch (err) {
        return err.message;
    }
}

function registerIpc() {
    let ipcMain = null;
    try {
        ipcMain = require('electron').ipcMain;
    } catch (_) {
        return;
    }
    if (!ipcMain) return;
    ipcMain.removeHandler('flow:previewDelete');
    ipcMain.handle('flow:previewDelete', (event, basePath, relPaths) => {
        try {
            if (!basePath || !Array.isArray(relPaths)) return { error: 'Invalid arguments', items: [] };
            return preview(basePath, relPaths);
        } catch (err) {
            console.error('[IPC] flow:previewDelete error:', err);
            return { error: err.message, items: [] };
        }
    });
}

module.exports = { readForDelete, preview, removeFile, registerIpc };