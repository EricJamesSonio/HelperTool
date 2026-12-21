'use strict';

const COOKIE_CALL_RE = /\b(?:res|reply|response|ctx)\.cookie\s*\(|\bcookies\.set\s*\(|\bsetCookie\s*\(/;
const NON_HELPER_NAMES = new Set([
  'res', 'reply', 'response', 'ctx', 'req', 'request', 'cookie', 'cookies', 'set', 'setCookie',
  'sign', 'encode', 'serialize', 'require', 'process', 'Math', 'JSON', 'Object', 'String',
  'Number', 'Boolean', 'Date', 'Array', 'Buffer', 'Promise', 'true', 'false', 'null', 'undefined',
  'function', 'return', 'const', 'let', 'var', 'if', 'else', 'true', 'false', 'async', 'await',
  'new', 'this', 'super', 'typeof', 'instanceof', 'of', 'in', 'for', 'while', 'switch', 'case',
]);

function escapeRe(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractCallArgs(text, openIndex) {
  const args = [];
  let buf = '';
  let depth = 0;
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;

  for (let i = openIndex; i < text.length && i < 4000; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (lineComment) {
      buf += ch;
      if (ch === '\n') lineComment = false;
      continue;
    }
    if (blockComment) {
      buf += ch;
      if (ch === '*' && next === '/') {
        buf += '/';
        i += 1;
        blockComment = false;
      }
      continue;
    }
    if (quote) {
      buf += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = '';
      }
      continue;
    }
    if (ch === '/' && next === '/') {
      buf += '//';
      i += 1;
      lineComment = true;
      continue;
    }
    if (ch === '/' && next === '*') {
      buf += '/*';
      i += 1;
      blockComment = true;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      buf += ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') {
      depth += 1;
      buf += ch;
      continue;
    }
    if (ch === ')' || ch === ']' || ch === '}') {
      if (ch === ')' && depth === 0) {
        args.push(buf);
        return args;
      }
      depth -= 1;
      buf += ch;
      continue;
    }
    if (ch === ',' && depth === 0) {
      args.push(buf);
      buf = '';
      continue;
    }
    buf += ch;
  }
  if (buf.trim()) args.push(buf);
  return args;
}

function cookieCallOptions(file, lineIndex) {
  const line = String((file.lines && file.lines[lineIndex]) || '');
  const m = COOKIE_CALL_RE.exec(line);
  if (!m) return '';
  const lines = file.lines || [];
  const text = lines.slice(lineIndex, Math.min(lines.length, lineIndex + 60)).join('\n');
  const openIndex = m.index + m[0].length;
  const args = extractCallArgs(text, openIndex);
  let options = '';
  if (m[0].indexOf('setCookie') !== -1) {
    if (args.length >= 3) options = args[args.length - 1];
  } else if (args.length >= 3) {
    options = args[2];
  } else if (args.length === 2 && /^\s*\{/.test(args[1])) {
    options = args[1];
  }
  return options.trim();
}

function scanBalanced(text, startIndex, openChar, closeChar) {
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let i = startIndex; i < text.length && i < 12000; i += 1) {
    const ch = text[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === openChar) depth += 1;
    else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) return text.slice(startIndex, i + 1);
    }
  }
  return text.slice(startIndex, Math.min(text.length, startIndex + 4000));
}

function findDefinition(file, name) {
  const lines = file.lines || [];
  const esc = escapeRe(name);
  const functionRe = new RegExp('\\bfunction\\s+' + esc + '\\s*\\(');
  const methodRe = new RegExp(
    '^\\s*(?:(?:public|private|protected|static|async|readonly|override|export)\\s+)*' + esc + '\\s*\\([^)]*\\)\\s*(?::[^={;]+)?\\{'
  );
  const varRe = new RegExp('^\\s*(?:export\\s+)?(?:const|let|var)\\s+' + esc + '\\b');

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (functionRe.test(line) || methodRe.test(line)) {
      const rest = lines.slice(i, Math.min(lines.length, i + 80)).join('\n');
      const brace = rest.indexOf('{');
      if (brace === -1) return rest.slice(0, 4000);
      return scanBalanced(rest, brace, '{', '}');
    }
    if (varRe.test(line)) {
      const rest = lines.slice(i, Math.min(lines.length, i + 80)).join('\n');
      let depth = 0;
      let quote = '';
      let escaped = false;
      for (let j = 0; j < rest.length && j < 4000; j += 1) {
        const ch = rest[j];
        if (quote) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === quote) quote = '';
          continue;
        }
        if (ch === "'" || ch === '"' || ch === '`') {
          quote = ch;
          continue;
        }
        if (ch === '{' || ch === '(' || ch === '[') depth += 1;
        else if (ch === '}' || ch === ')' || ch === ']') depth -= 1;
        else if (ch === ';' && depth <= 0) return rest.slice(0, j + 1);
        else if (ch === '\n' && depth <= 0 && j > line.length) return rest.slice(0, j);
      }
      return rest.slice(0, 4000);
    }
  }
  return '';
}

function resolveOptionsText(file, text, depth, seen) {
  let out = String(text || '');
  if (depth >= 3) return out;
  const re = /\b([A-Za-z_$][\w$]*)\b/g;
  let m = re.exec(out);
  while (m) {
    const name = m[1];
    m = re.exec(out);
    if (NON_HELPER_NAMES.has(name) || seen.has(name)) continue;
    const def = findDefinition(file, name);
    if (!def) continue;
    seen.add(name);
    out += '\n' + def;
    out += '\n' + resolveOptionsText(file, def, depth + 1, seen);
  }
  return out;
}

function cookieOptionsText(file, lineIndex) {
  const raw = cookieCallOptions(file, lineIndex);
  if (!raw) return '';
  return resolveOptionsText(file, raw, 0, new Set());
}

function optionEnabled(text, name) {
  if (!text) return false;
  const re = new RegExp('\\b' + escapeRe(name) + '\\s*:\\s*([^,}\\n]+)', 'i');
  const m = re.exec(text);
  if (m) {
    const value = m[1].trim();
    if (/^(?:false|null|undefined|0)\b/i.test(value)) return false;
    return true;
  }
  const shorthand = new RegExp('[{,]\\s*' + escapeRe(name) + '\\s*(?=[,}])', 'i');
  return shorthand.test(text);
}

function optionValue(text, name) {
  if (!text) return '';
  const re = new RegExp('\\b' + escapeRe(name) + '\\s*:\\s*([^,}\\n]+)', 'i');
  const m = re.exec(text);
  return m ? m[1].trim() : '';
}

function hasOptionKey(text, name) {
  if (!text) return false;
  if (new RegExp('\\b' + escapeRe(name) + '\\s*:', 'i').test(text)) return true;
  const shorthand = new RegExp('[{,]\\s*' + escapeRe(name) + '\\s*(?=[,}])', 'i');
  return shorthand.test(text);
}

module.exports = {
  cookieCallOptions,
  cookieOptionsText,
  optionEnabled,
  optionValue,
  hasOptionKey,
};
