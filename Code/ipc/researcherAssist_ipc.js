'use strict';

// Clipboard, temp-file and ticket question helpers for the Researcher sidebar.
// The claude.ai BrowserView owns focus after the user copies a reply, so the
// renderer cannot use navigator.clipboard; the main process clipboard works
// regardless of focus.
// Channels are namespaced "researcherAssist:" and every reply is a JSON
// string, so nothing here can collide with another handler or fail to clone.

const { ipcMain, clipboard } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHANNELS = [
    'researcherAssist:readClipboard',
    'researcherAssist:writeClipboard',
    'researcherAssist:tempFile',
    'researcherAssist:askQuestion',
];

const QUESTION_NOTE = 'This is only a question about the task. For this one reply, answer in plain text '
    + 'without HelperTool markers or code batches, and do not change any files. '
    + 'The HelperTool response format applies again from my next message.';

function reply(obj) {
    try {
        return JSON.stringify(obj);
    } catch (err) {
        return JSON.stringify({ success: false, error: String(err && err.message ? err.message : err) });
    }
}

async function askQuestion(sender, { ticketId, text, images } = {}) {
    const ticketStore = require('../utils/ticketStore');
    const bridgeClient = require('../utils/bridgeClient');
    const ticket = ticketStore.get(ticketId);
    const question = String(text || '').trim();
    if (!ticket || ticket.state !== 'awaiting_human_review') throw new Error('ticket_not_awaiting_review');
    if (!question) throw new Error('question_required');

    const base = '/jobs/' + encodeURIComponent(ticket.id);
    const resume = await bridgeClient.post(base + '/resume', {
        accountId: ticket.accountId,
        conversationUrl: ticket.conversationUrl || '',
        round: ticket.round,
    });
    if (!resume || resume.ok !== true) throw new Error((resume && resume.reason) || 'conversation_unavailable');

    const record = (kind, title, body) => {
        ticketStore.addTimeline(ticket.id, { kind, title, text: body });
        if (!sender.isDestroyed()) sender.send('automation:ticket', ticketStore.get(ticket.id));
    };

    record('outbound', 'Question sent to browser', question);
    const result = await bridgeClient.post(base + '/question', {
        text: question + '\n\n' + QUESTION_NOTE,
        images: Array.isArray(images) ? images.slice(0, 5) : [],
    });
    if (!result || result.ok !== true) throw new Error((result && result.reason) || 'question_failed');
    record('reply', 'Answer', result.answer);
    return result.answer;
}

function register() {
    for (const ch of CHANNELS) {
        try { ipcMain.removeHandler(ch); } catch (_) {}
    }

    ipcMain.handle('researcherAssist:readClipboard', () => {
        try {
            return reply({ success: true, text: String(clipboard.readText() || '') });
        } catch (err) {
            return reply({ success: false, text: '', error: err.message });
        }
    });

    ipcMain.handle('researcherAssist:writeClipboard', (event, text) => {
        try {
            clipboard.writeText(typeof text === 'string' ? text : '');
            return reply({ success: true });
        } catch (err) {
            return reply({ success: false, error: err.message });
        }
    });

    ipcMain.handle('researcherAssist:tempFile', (event, name) => {
        try {
            const raw = name ? String(name) : 'out.txt';
            const safe = raw.replace(/[^a-zA-Z0-9._-]/g, '_');
            const dir = path.join(os.tmpdir(), 'helpertool-researcher');
            fs.mkdirSync(dir, { recursive: true });
            return reply({ success: true, filePath: path.join(dir, safe) });
        } catch (err) {
            return reply({ success: false, error: err.message });
        }
    });

    ipcMain.handle('researcherAssist:askQuestion', async (event, payload) => {
        try {
            return reply({ success: true, answer: await askQuestion(event.sender, payload) });
        } catch (err) {
            return reply({ success: false, error: err.message });
        }
    });
}

module.exports = { register };