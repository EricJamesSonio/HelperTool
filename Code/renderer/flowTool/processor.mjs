import { MARKERS, parseReply } from '../researcher/assist/protocol.mjs';

const SURGICAL_HEADER_RE = /^(.*?)\s+\((add(?:\s+after|\s+before)?|replace|update|remove)\s*:\s*([^)]+)\)\s*$/i;

function parseFileHeader(value) {
  const raw = String(value || '').trim().replace(/^["'`]|["'`]$/g, '');
  const match = SURGICAL_HEADER_RE.exec(raw);
  if (!match) return { relPath: raw, mode: 'full', target: null };
  const operation = match[2].toLowerCase().replace(/\s+/g, '');
  const mode = operation === 'addafter' || operation === 'add' ? 'addAfter'
    : operation === 'addbefore' ? 'addBefore'
      : operation === 'remove' ? 'remove'
        : 'update';
  return { relPath: match[1].trim(), mode, target: match[3].trim() };
}

function parseFileEntries(container) {
  if (!container || typeof container.text !== 'string') {
    return { entries: [], error: 'No complete file blocks were found; expected a repo-relative path, <<<START, file contents, and <<<END.' };
  }
  const lines = container.text.replace(/\r\n?/g, '\n').split('\n');
  const entries = [];
  let error = '';
  for (let i = 0; i < lines.length; i += 1) {
    const start = /^(.*?)\s*<<<+\s*START\s*>*\s*$/i.exec(lines[i].trim());
    if (!start) continue;
    let header = start[1].trim();
    if (!header && i > 0) header = lines[i - 1].trim();
    const parsedHeader = parseFileHeader(header);
    if (!parsedHeader.relPath || parsedHeader.relPath.includes('\0')) {
      error = 'A file block is missing its repo-relative path.';
      break;
    }
    let end = i + 1;
    while (end < lines.length && !/^\s*<<<+\s*END\s*>*\s*$/i.test(lines[end])) end += 1;
    if (end === lines.length) {
      error = 'The file block for ' + parsedHeader.relPath + ' is missing <<<END; the reply may have been cut off.';
      break;
    }
    entries.push({
      relPath: parsedHeader.relPath,
      content: lines.slice(i + 1, end).join('\n'),
      mode: parsedHeader.mode,
      target: parsedHeader.target,
    });
    i = end;
  }
  if (!entries.length && !error) {
    error = 'No complete <<<START / <<<END file blocks were found in the reply.';
  }
  if (!error && container.missingEnd) {
    error = 'The reply contains an unterminated file block.';
  }
  return { entries, error };
}

function parseAutomationReply(text) {
  const normal = parseReply(text);
  if (normal) return normal;
  const source = String(text || '').replace(/\r\n?/g, '\n');
  const firstMarker = /\^\|(provide-codebase|send-file-contents|output-results|human-review-needed|done-ready-review)\|\^/i
    .exec(source.slice(0, 1024));
  if (!firstMarker) return null;
  const marker = '^|' + firstMarker[1].toLowerCase() + '|^';
  return parseReply(marker + '\n' + source.slice(firstMarker.index + firstMarker[0].length));
}

function classifyReply(basePath, text, parsed) {
  if (!parsed) return { kind: 'unknown', text: String(text || ''), parsed: null };
  if (parsed.marker === MARKERS.SEND_FILE_CONTENTS) {
    return { kind: 'file_request', paths: parsed.paths || [], parsed };
  }
  if (parsed.marker === MARKERS.PROVIDE_CODEBASE) {
    return { kind: 'codebase_request', parsed };
  }
  if (parsed.marker === MARKERS.OUTPUT_RESULTS) {
    const blocks = parseFileEntries(parsed.container);
    return {
      kind: 'file_changes',
      review: {
        basePath: basePath || '',
        entries: blocks.entries,
        error: blocks.error,
      },
      parsed,
    };
  }
  if (parsed.marker === MARKERS.HUMAN_REVIEW) {
    return { kind: 'human_review', lines: (parsed.notes || '').split('\n').filter(Boolean), parsed };
  }
  if (parsed.marker === MARKERS.DONE) {
    return { kind: 'done_ready_review', lines: (parsed.notes || '').split('\n').filter(Boolean), parsed };
  }
  return { kind: 'unknown', text: String(text || ''), parsed };
}

export function processText(basePath, text) {
  return classifyReply(basePath, text, parseReply(text));
}

export function processAutomationText(basePath, text) {
  return classifyReply(basePath, text, parseAutomationReply(text));
}
