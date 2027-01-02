import { diffLines, diffStats } from './review.js';

function describe(item) {
  if (item.refused) {
    return 'Protected or outside the repo, so it will not be deleted.';
  }
  if (item.exists) {
    return item.restorable ? '' : 'Too large or binary: this delete cannot be reverted from History.';
  }
  if (item.matches.length > 1) {
    return 'Several files match, so nothing will be deleted: ' + item.matches.join(', ');
  }
  return 'File not found, so nothing will be deleted.';
}

function toEntry(item) {
  const diff = diffLines(item.content, '');
  return {
    relPath: item.relPath,
    content: '',
    resolved: item.resolved,
    candidates: [],
    ambiguous: false,
    mode: 'delete',
    target: null,
    repairs: [],
    invalid: false,
    allowInvalid: false,
    skipped: !item.exists,
    blocked: !item.exists,
    restorable: item.restorable,
    exists: item.exists,
    warning: describe(item),
    parseWarning: '',
    applied: false,
    diff,
    stats: diffStats(diff),
    original: item.content,
    final: '',
    diffError: '',
    syntaxError: '',
    result: '',
  };
}

export async function buildDeleteEntries(basePath, relPaths, previewDelete) {
  const res = await previewDelete(basePath, relPaths);
  if (!res || res.error) throw new Error((res && res.error) || 'Delete preview failed.');
  return res.items.map(toEntry);
}