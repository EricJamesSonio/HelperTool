'use strict';

const fs = require('fs');
const path = require('path');

const target = path.join(__dirname, '..', 'renderer', 'flowTool', 'AI_RULE_LATEST.md');
const open = '<<' + '<START';
const close = '<<' + '<END';
const anchor = '## Automation ticket context';
const title = '### Deleting files (Flow Tool)';

const section = [
    title,
    '',
    'To delete a file, put `(Delete)` after its full repo-relative path and leave the block empty, inside the same single container as the other files:',
    '',
    '```',
    'src/old/helper.js (Delete)',
    open,
    close,
    '```',
    '',
    '- One block per file. Files only, never folders or wildcards.',
    '- The block must be empty. A delete block with content is ignored.',
    '- `(Delete)` removes the whole file. To remove one function or selector, use `(Remove: T)`.',
    '- Only delete a file you have seen, or whose exact path appears in the codebase listing.',
    '- Before deleting, update every import and reference to that file in the same batch.',
    '- To move or rename: send a full-file block for the new path and a delete block for the old path.',
    '- Never delete .env files, credentials, key files or anything under .git.',
    '',
    '',
].join('\n');

const original = fs.readFileSync(target, 'utf-8');
const eol = original.includes('\r\n') ? '\r\n' : '\n';
const source = original.replace(/\r\n/g, '\n');

if (source.includes(title)) {
    console.log('Delete rule already present.');
} else {
    const at = source.indexOf(anchor);
    const next = at === -1
        ? source.trimEnd() + '\n\n' + section
        : source.slice(0, at) + section + source.slice(at);
    fs.writeFileSync(target, next.replace(/\n/g, eol), 'utf-8');
    console.log('Delete rule added to ' + target);
}