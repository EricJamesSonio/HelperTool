'use strict';

const fs = require('fs');
const path = require('path');

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_SCAN = 50000;
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', 'vendor']);

function normalizeRel(rel) {
    return String(rel || '').replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
}

function safeFile(basePath, rel) {
    const root = path.resolve(basePath);
    const abs = path.resolve(root, normalizeRel(rel));
    if (!abs.startsWith(root + path.sep)) return null;
    const parts = path.relative(root, abs).split(path.sep);
    if (parts.some((p) => p.toLowerCase() === '.git')) return null;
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
    while (queue.length && scanned < MAX_SCAN) {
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
    let resolved = rel;
    let matches = [];
    if (!isFile(safeFile(basePath, rel)) && rel.includes('/')) {
        matches = findBySuffix(basePath, rel);
        if (matches.length === 1) resolved = matches[0];
    }
    const state = readForDelete(safeFile(basePath, resolved));
    return {
        relPath: relPath,
        resolved: resolved,
        exists: state.existed,
        content: state.content || '',
        restorable: !state.big,
        matches: matches,
    };
}

function preview(basePath, relPaths) {
    return { items: relPaths.map((rel) => previewOne(basePath, rel)) };
}

function removeFile(basePath, rel) {
    const abs = safeFile(basePath, rel);
    if (!abs) return 'Path is outside the repo or not allowed.';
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