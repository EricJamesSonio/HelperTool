const START_RE = /^(.*?)\s*<<<+\s*START\s*>*\s*$/i;
const END_RE = /^\s*<<<+\s*END\s*>*\s*$/i;
const DELETE_RE = /^(.+?)\s+\(delete(?:\s+file)?\)\s*$/i;

export function splitDeleteBlocks(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  const deletes = [];
  const rejected = [];
  let hasBlocks = false;
  for (let i = 0; i < lines.length; i += 1) {
    const start = START_RE.exec(lines[i].trim());
    if (!start) {
      out.push(lines[i]);
      continue;
    }
    const inline = start[1].trim();
    const header = inline || String(out[out.length - 1] || '').trim();
    let end = i + 1;
    while (end < lines.length && !END_RE.test(lines[end])) end += 1;
    if (end === lines.length) {
      hasBlocks = true;
      out.push(...lines.slice(i));
      break;
    }
    const match = DELETE_RE.exec(header.replace(/^["'`]|["'`]$/g, ''));
    if (match) {
      if (!inline) out.pop();
      const relPath = match[1].trim();
      const empty = lines.slice(i + 1, end).every((line) => !line.trim());
      if (!empty) rejected.push(relPath);
      else if (!deletes.includes(relPath)) deletes.push(relPath);
    } else {
      hasBlocks = true;
      out.push(...lines.slice(i, end + 1));
    }
    i = end;
  }
  return { rest: out.join('\n'), deletes, rejected, hasBlocks };
}