'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const NPM_TIMEOUT_MS = 45000;
const CERT_READ_BYTES = 65536;
const SEVERITY_MAP = [
  ['critical', 'critical'],
  ['high', 'high'],
  ['moderate', 'medium'],
  ['low', 'low'],
];
const DEV_MARKERS = [
  '/@vite/client',
  '/@react-refresh',
  'webpack-dev-server',
  '__webpack_hmr',
  '__nextjs_source-map',
  '__nextjs_original-stack-frame',
  '__nextjs_launch-editor',
  'next-devtools',
  'webpack-internal:///',
];
const DEV_NOTE = ' This was found on a development server, so run the test again against a production build before you trust it.';
const SQL_TITLE = 'SQL text built with template-literal values';
const SAFE_IDENT_CALL_RE = /^(?:[\w$.]*\.)?(?:quoteIdent|quoteIdentifier|escapeIdentifier|quoteName|ident)\s*\(/;
const CONSTANT_NAME_RE = /^[A-Z][A-Z0-9_]*$/;
const PUBLIC_PATH_RE = /\/(?:health|healthz|healthcheck|livez|readyz|ping|status|version)(?:\/|$|\?)/i;
const TYPE_DECL_RE = /^\s*(?:export\s+)?(?:declare\s+)?(?:type|interface)\s/;
const OPEN_API_TITLE = 'API endpoint answers without login';

function interpolationsAreSafe(text) {
  const re = /\$\{([^}]*)\}/g;
  const source = String(text || '');
  let count = 0;
  let m = re.exec(source);
  while (m) {
    count += 1;
    const expr = m[1].trim();
    if (!SAFE_IDENT_CALL_RE.test(expr) && !CONSTANT_NAME_RE.test(expr)) return false;
    m = re.exec(source);
  }
  return count > 0;
}

const SQL_CONCAT_TITLE = 'SQL text joined with + to other values';
const SQL_STRING_RE = /^(?:'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\$]|\\.)*`)$/s;
const SQL_NUMBER_RE = /^-?\d+(?:\.\d+)?$/;
const SQL_CONST_NAME_RE = /^[A-Z][A-Z0-9_]*$/;

function splitTopLevel(text, separator) {
  const parts = [];
  let start = 0;
  let depth = 0;
  let quote = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '(' || ch === '[' || ch === '{') depth += 1;
    else if (ch === ')' || ch === ']' || ch === '}') depth -= 1;
    else if (ch === separator && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function extractCallArgs(text, openParenIndex) {
  let depth = 0;
  let quote = '';
  for (let i = openParenIndex; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i += 1;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) return { args: text.slice(openParenIndex + 1, i), end: i };
    }
  }
  return null;
}

function extractSqlArgument(line) {
  const m = /\.\w+\s*\(/.exec(line);
  if (!m) return '';
  const open = line.indexOf('(', m.index);
  const found = extractCallArgs(line, open);
  return found ? found.args : '';
}

function findVarInit(file, name) {
  const re = new RegExp('^\\s*(?:const|let|var)\\s+' + name + '\\s*=\\s*(.+?);?\\s*$');
  for (const line of file.lines) {
    const m = re.exec(line);
    if (m) return m[1];
  }
  return '';
}

function arrayIsConstantFilled(file, name, seen) {
  const declRe = new RegExp('\\b(?:const|let|var)\\s+' + name + '\\s*=\\s*\\[([^\\]]*)\\]');
  let declared = false;
  for (let lineIndex = 0; lineIndex < file.lines.length; lineIndex += 1) {
    const line = file.lines[lineIndex];
    if (!line || !new RegExp('\\b' + name + '\\b').test(line)) continue;
    if (declRe.test(line)) {
      declared = true;
      continue;
    }
    if (new RegExp('\\b' + name + '\\s*\\[[^\\]]*\\]\\s*=').test(line)) return false;
    if (new RegExp('\\b' + name + '\\s*=(?!=)').test(line)) return false;
    if (new RegExp('\\b' + name + '\\.(?:unshift|splice|pop|shift|concat|sort|reverse|fill)\\b').test(line)) return false;
    const pushRe = new RegExp('\\b' + name + '\\.push\\s*\\(', 'g');
    let pm;
    while ((pm = pushRe.exec(line))) {
      const open = line.indexOf('(', pm.index);
      const found = extractCallArgs(line, open);
      if (!found) return false;
      const args = splitTopLevel(found.args, ',');
      for (const arg of args) {
        if (!sqlExprIsSafe(file, arg, seen)) return false;
      }
      pushRe.lastIndex = found.end + 1;
    }
  }
  if (!declared) return false;
  const declLine = file.lines.find((l) => declRe.test(l)) || '';
  const decl = declRe.exec(declLine);
  if (decl && decl[1].trim()) {
    for (const item of splitTopLevel(decl[1], ',')) {
      if (item.trim() && !sqlExprIsSafe(file, item, seen)) return false;
    }
  }
  return true;
}

function sqlExprIsSafe(file, raw, seen) {
  let expr = String(raw || '').trim();
  if (!expr) return false;
  while (expr.startsWith('(') && expr.endsWith(')')) {
    const found = extractCallArgs(expr, 0);
    if (!found || found.end !== expr.length - 1) break;
    expr = expr.slice(1, -1).trim();
  }
  if (!expr) return false;
  if (SQL_STRING_RE.test(expr) || SQL_NUMBER_RE.test(expr)) return true;
  if (SQL_CONST_NAME_RE.test(expr)) return true;
  if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\.length$/.test(expr)) return true;

  if (!/\?\./.test(expr)) {
    const ternary = splitTopLevel(expr, '?');
    if (ternary.length === 2) {
      const branches = splitTopLevel(ternary[1], ':');
      if (branches.length === 2) {
        return sqlExprIsSafe(file, branches[0], seen) && sqlExprIsSafe(file, branches[1], seen);
      }
    }
  }

  const parts = splitTopLevel(expr, '+');
  if (parts.length > 1) return parts.every((part) => sqlExprIsSafe(file, part, seen));

  const joinMatch = /^([A-Za-z_$][\w$]*)\s*\.\s*join\s*\(([\s\S]*)\)$/.exec(expr);
  if (joinMatch) {
    if (!sqlExprIsSafe(file, joinMatch[2], seen)) return false;
    return arrayIsConstantFilled(file, joinMatch[1], seen);
  }

  const id = /^([A-Za-z_$][\w$]*)$/.exec(expr);
  if (id) {
    const name = id[1];
    if (seen.has(name)) return false;
    const init = findVarInit(file, name);
    if (!init) return false;
    const next = new Set(seen);
    next.add(name);
    return sqlExprIsSafe(file, init, next);
  }
  return false;
}

function sqlConcatIsSafe(ctx, finding) {
  if (!finding || !/^SQL text joined with \+/.test(String(finding.title || ''))) return false;
  const file = (ctx.corpus || []).find((f) => f.rel === finding.file);
  if (!file || !finding.line) return false;
  const line = file.lines[finding.line - 1] || '';
  const arg = extractSqlArgument(line);
  if (!arg) return false;
  return sqlExprIsSafe(file, arg, new Set());
}

function certificateOnly(ctx, rel) {
  if (!/\.(?:pem|crt|cer)$/i.test(rel)) return false;
  let text = '';
  try {
    const fd = fs.openSync(path.join(ctx.repoPath, rel), 'r');
    try {
      const buf = Buffer.alloc(CERT_READ_BYTES);
      const read = fs.readSync(fd, buf, 0, CERT_READ_BYTES, 0);
      text = buf.toString('utf8', 0, read);
    } finally {
      fs.closeSync(fd);
    }
  } catch (e) {
    return false;
  }
  return /-----BEGIN CERTIFICATE-----/.test(text) && !/PRIVATE KEY-----/.test(text);
}

function isDevServer(ctx) {
  if (ctx.devServer !== undefined) return ctx.devServer;
  const body = ctx.net && ctx.net.root ? String(ctx.net.root.body || '') : '';
  const bodyMarker = DEV_MARKERS.find((marker) => body.indexOf(marker) !== -1) || '';
  const crawlMarkers =
    ctx.crawl && Array.isArray(ctx.crawl.devMarkers) ? ctx.crawl.devMarkers.filter(Boolean) : [];
  const internal =
    ctx.crawl && Array.isArray(ctx.crawl.internalEndpoints) ? ctx.crawl.internalEndpoints : [];
  ctx.devServer = !!bodyMarker || crawlMarkers.length > 0 || internal.length > 0;
  if (ctx.devServer) {
    const seen = bodyMarker || crawlMarkers[0] || (internal[0] && internal[0].url) || '';
    ctx.say(
      'The target looks like a development server' +
        (seen ? ' (' + String(seen).slice(0, 90) + ')' : '') +
        ', so header, CSP, source-map and debug findings are marked for review.'
    );
  }
  return ctx.devServer;
}

function reviewOnDevServer(test) {
  const original = test.run;
  test.run = async (ctx) => {
    const res = await original(ctx);
    if (!res || res.status !== 'fail' || !Array.isArray(res.findings) || !isDevServer(ctx)) return res;
    const findings = res.findings.map((f) => Object.assign({}, f, { confidence: 'review', detail: String(f.detail || '') + DEV_NOTE }));
    return Object.assign({}, res, { status: 'review', findings });
  };
}

function dropFindings(test, h, shouldDrop, note) {
  const original = test.run;
  test.run = async (ctx) => {
    const res = await original(ctx);
    if (!res || !Array.isArray(res.findings) || !res.findings.length) return res;
    const kept = res.findings.filter((f) => !shouldDrop(f, ctx));
    const dropped = res.findings.length - kept.length;
    if (!dropped) return res;
    return Object.assign(h.outcome(kept), { reason: dropped + ' ' + note });
  };
}

async function secretFilesRun(ctx, h) {
  const sensitive = ctx.files.filter((f) => h.sensitiveRe.test(f.rel));
  if (!sensitive.length) return h.outcome([]);
  const tracked = h.trackedFiles(ctx.repoPath);
  const findings = [];
  for (const f of sensitive) {
    const cert = certificateOnly(ctx, f.rel);
    if (tracked && tracked.has(f.rel)) {
      if (cert) {
        findings.push(
          h.finding({
            severity: 'low',
            confidence: 'review',
            title: f.rel + ' is a certificate file committed to git',
            detail: 'It holds only a public certificate and no private key, which is normally safe to commit. If a matching private key file exists, keep that one out of git.',
            file: f.rel,
            fix: 'No action is needed for a CA or public certificate. Rotate it only if it is a client certificate that pairs with a private key.',
          })
        );
      } else {
        findings.push(
          h.finding({
            severity: 'critical',
            title: f.rel + ' is committed to git',
            detail: 'This file normally holds secrets. Anyone who can read the repository, or any old clone, can read it.',
            file: f.rel,
            fix: 'Run git rm --cached "' + f.rel + '", add it to .gitignore, and rotate every secret inside it, because it stays in git history.',
          })
        );
      }
    } else if (!tracked) {
      if (cert) continue;
      findings.push(
        h.finding({
          severity: 'high',
          confidence: 'review',
          title: f.rel + ' exists and git ignore rules could not be checked',
          detail: 'This folder is not a git repository (or git is missing), so the check could not tell whether the file is protected.',
          file: f.rel,
          fix: 'Make sure this file is listed in .gitignore before the folder is ever committed.',
        })
      );
    } else if (!cert && !h.isIgnored(ctx.repoPath, f.rel)) {
      findings.push(
        h.finding({
          severity: 'high',
          title: f.rel + ' is not ignored by git',
          detail: 'It is not committed yet, but a single "git add ." would commit it.',
          file: f.rel,
          fix: 'Add "' + f.rel + '" to .gitignore.',
        })
      );
    }
  }
  return h.outcome(findings);
}

function runNpm(h, cwd, extraArgs) {
  return new Promise((resolve) => {
    let out = '';
    let errOut = '';
    let settled = false;
    let timer = null;
    let child = null;

    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolve(value);
    };

    try {
      child = spawn('npm', ['audit', '--json', '--no-color', '--ignore-scripts'].concat(extraArgs), {
        cwd,
        shell: process.platform === 'win32',
        windowsHide: true,
        env: h.npmEnv(),
      });
    } catch (e) {
      const failure = h.classifyNpmFailure(e.message);
      finish({ error: 'npm could not be started: ' + failure.message, reasonCode: failure.code });
      return;
    }

    timer = setTimeout(() => {
      h.killTree(child);
      finish({ error: 'npm audit timed out after ' + Math.round(NPM_TIMEOUT_MS / 1000) + 's.', reasonCode: 'timeout' });
    }, NPM_TIMEOUT_MS);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      if (out.length < 8 * 1024 * 1024) out += chunk;
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      if (errOut.length < 64 * 1024) errOut += chunk;
    });
    child.on('error', (err) => {
      const failure = h.classifyNpmFailure(err.message);
      finish({ error: 'npm could not be started: ' + failure.message, reasonCode: failure.code });
    });
    child.on('close', (code) => {
      const stderr = errOut.trim();
      if (!out.trim()) {
        const failure = h.classifyNpmFailure(stderr || (code ? 'npm audit exited with code ' + code : ''));
        finish({ error: failure.message, reasonCode: failure.code });
        return;
      }
      let json;
      try {
        json = JSON.parse(out);
      } catch (e) {
        const failure = h.classifyNpmFailure(stderr || 'npm audit did not return a readable report.');
        finish({ error: failure.message, reasonCode: failure.code });
        return;
      }
      if (json && json.error) {
        const failure = h.classifyNpmFailure(json.error.summary || json.error.code || stderr);
        finish({ error: failure.message, reasonCode: failure.code });
        return;
      }
      finish({ json });
    });
  });
}

function countsOf(json) {
  return (json && json.metadata && json.metadata.vulnerabilities) || {};
}

function plural(count) {
  return count === 1 ? 'y' : 'ies';
}

async function npmAuditRun(ctx, h) {
  const targets = ctx.deps.byRoot
    .filter((r) => fs.existsSync(path.join(r.root, 'package-lock.json')) || fs.existsSync(path.join(r.root, 'npm-shrinkwrap.json')))
    .slice(0, 3);
  if (!targets.length) return h.skip('No package-lock.json was found, so npm audit cannot run.');

  const findings = [];
  const problems = [];
  const codes = [];
  let audited = 0;
  let devOnlyTotal = 0;

  for (const target of targets) {
    const label = target.rel || 'root';
    ctx.say('npm audit in ' + label + ' ...');
    const runs = await Promise.all([runNpm(h, target.root, []), runNpm(h, target.root, ['--omit=dev'])]);
    const full = runs[0];
    const prod = runs[1];
    if (full.error) {
      problems.push(label + ': ' + full.error);
      if (full.reasonCode) codes.push(full.reasonCode);
      continue;
    }
    audited += 1;

    const split = !prod.error;
    const main = split ? prod.json : full.json;
    const mainMeta = countsOf(main);
    const mainList = Object.values(main.vulnerabilities || {});

    for (const pair of SEVERITY_MAP) {
      const npmSev = pair[0];
      const sev = pair[1];
      const count = mainMeta[npmSev] || 0;
      if (!count) continue;
      const names = mainList
        .filter((v) => v.severity === npmSev)
        .map((v) => v.name)
        .slice(0, 6)
        .join(', ');
      findings.push(
        h.finding({
          severity: sev,
          title: count + ' ' + npmSev + ' vulnerabilit' + plural(count) + ' in ' + label + ' dependencies' + (split ? ' (production)' : ''),
          detail: 'npm audit reports known security advisories for packages this project uses.',
          file: target.file,
          evidence: names ? 'Packages: ' + names : '',
          fix: 'Run "npm audit fix" in ' + (target.rel || 'the project folder') + '. Use --force only after reading what it changes, and run the tests afterwards.',
        })
      );
    }

    if (split) {
      const fullMeta = countsOf(full.json);
      const prodMeta = countsOf(prod.json);
      const prodNames = new Set(mainList.map((v) => v.name));
      const fullList = Object.values(full.json.vulnerabilities || {});
      const parts = [];
      const names = [];
      let total = 0;
      for (const pair of SEVERITY_MAP) {
        const diff = Math.max(0, (fullMeta[pair[0]] || 0) - (prodMeta[pair[0]] || 0));
        if (!diff) continue;
        total += diff;
        parts.push(diff + ' ' + pair[0]);
      }
      for (const v of fullList) {
        if (!prodNames.has(v.name) && names.length < 6) names.push(v.name);
      }
      if (total) {
        devOnlyTotal += total;
        findings.push(
          h.finding({
            severity: 'low',
            confidence: 'review',
            title: total + ' vulnerabilit' + plural(total) + ' in ' + label + ' dev-only packages (' + parts.join(', ') + ')',
            detail: 'These packages are only used to build or test the project, so they are not part of the app that users run. They still matter on your own machine and in CI.',
            file: target.file,
            evidence: names.length ? 'Packages: ' + names.join(', ') : '',
            fix: 'Run "npm audit fix" in ' + (target.rel || 'the project folder') + ' when convenient, and update test tools such as vitest.',
          })
        );
      }
    }
  }

  if (!audited) {
    const reason = problems.join(' ') || 'npm audit could not run.';
    return Object.assign(h.skip(reason), { reasonCode: codes[0] || 'tooling' });
  }

  const result = h.outcome(findings);
  const notes = [];
  if (problems.length) notes.push('Some folders could not be audited: ' + problems.join(' '));
  if (devOnlyTotal) notes.push(devOnlyTotal + ' dev-only vulnerabilities are reported at low severity because they are not shipped to users.');
  if (notes.length) {
    const count = findings.length
      ? findings.length + ' finding' + (findings.length === 1 ? '' : 's') + '. '
      : '';
    result.reason = count + notes.join(' ');
  }
  return result;
}

function apply(tests, h) {
  const find = (id) => tests.find((t) => t.id === id);

  const secrets = find('secrets-files');
  if (secrets) secrets.run = (ctx) => secretFilesRun(ctx, h);

  const npmAudit = find('npm-audit');
  if (npmAudit) npmAudit.run = (ctx) => npmAuditRun(ctx, h);

  const sql = find('sql-concat');
  if (sql) {
    dropFindings(
      sql,
      h,
      (f, ctx) => (f.title === SQL_TITLE && interpolationsAreSafe(f.evidence)) || sqlConcatIsSafe(ctx, f),
      'SQL line(s) built only from quoted identifiers or constants were not reported.'
    );
  }

  const tls = find('tls-verify');
  if (tls) {
    dropFindings(
      tls,
      h,
      (f) => TYPE_DECL_RE.test(String(f.evidence || '')) || /\.d\.ts$/.test(String(f.file || '')),
      'TLS line(s) inside type definitions were not reported.'
    );
  }

  const apiOpen = find('crawl-api-exposure');
  if (apiOpen) {
    dropFindings(
      apiOpen,
      h,
      (f) => String(f.title || '').indexOf(OPEN_API_TITLE) === 0 && PUBLIC_PATH_RE.test(String(f.title || '')),
      'health or status endpoint(s) that are public by design were not reported.'
    );
  }

  for (const id of [
    'dyn-headers',
    'dyn-isolation-headers',
    'dyn-errors',
    'dyn-csp-quality',
    'dyn-source-maps',
    'dyn-api-server',
    'crawl-sensitive-extra',
    'crawl-error-leak',
  ]) {
    const test = find(id);
    if (test) reviewOnDevServer(test);
  }

  tests.push(...require('./auditExtra6').createTests(h));
}

module.exports = {
  apply,
  _internals: { interpolationsAreSafe, sqlConcatIsSafe, sqlExprIsSafe, certificateOnly, TYPE_DECL_RE, PUBLIC_PATH_RE, isDevServer },
};
