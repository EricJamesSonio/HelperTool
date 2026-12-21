'use strict';

const { cookieOptionsText, optionEnabled, optionValue } = require('./cookieOptions');

const TOOL_PATH_RE = /(?:^|\/)services\/security\//;
const COMMENT_RE = /^(?:\/\/|\*|\/\*|#|<!--)/;
const JS_SOURCE_RE = /\.(?:[cm]?js|jsx|tsx?)$/i;
const EVIL_HOST = 'evil.example';
const JWT_LIBS = ['jsonwebtoken', 'jose', '@nestjs/jwt', 'jwt-simple', 'njwt', 'fast-jwt', 'express-jwt', '@fastify/jwt'];
const SESSION_NAME_RE = /sess|token|auth|jwt|sid/i;
const WORD_RE = /token|secret|passw|session|otp|nonce|api[_-]?key|csrf|reset|verif(?:y|ication)|one[-_ ]?time|confirmation|recovery/i;
const INTERNAL_ASSET_RE = /(?:^|\/)(?:node_modules[^/]*|next-devtools|__nextjs|@vite|@react-refresh)(?:\/|$)|webpack-internal|next_dist_compiled/i;

const JWT_NONE_RE = /\balgorithms?\s*:\s*(?:\[[^\]]*)?['"]none['"]/i;
const JWT_IGNORE_EXP_RE = /\bignoreExpiration\s*:\s*true\b/;
const JWT_CALL_PREFIX = '\\b(?:jwt|jsonwebtoken|jwtService)\\.';
const JWT_GENERIC = '\\s*(?:<[^;\\n()]{0,120}>)?\\s*';
const JWT_LITERAL_RE = new RegExp(JWT_CALL_PREFIX + '(?:sign|verify)(?:Async)?' + JWT_GENERIC + '\\([^,]+,\\s*[\'"][^\'"]{3,}[\'"]');
const JWT_VERIFY_RE = new RegExp(JWT_CALL_PREFIX + 'verify(?:Async)?' + JWT_GENERIC + '\\(');

const TLS_RES = [/NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0/, /rejectUnauthorized\s*:\s*false/];

const RANDOM_RE = /\bMath\.random\s*\(\s*\)/;

const COOKIE_CALL_RE = /\b(?:res|reply|response|ctx)\.cookie\s*\(|\bcookies\.set\s*\(|\bsetCookie\s*\(/;
const COOKIE_DEF_RE = /\bfunction\s+setCookie\b|\b(?:const|let|var)\s+setCookie\b|\bsetCookie\s*[:=]/;
const SECURE_FALSE_RE = /\bsecure\s*:\s*false\b/i;
const COOKIE_FLAGS = ['httpOnly', 'secure', 'sameSite'];

const EXEC_BARE_RE = /(?:^|[^.\w$])(?:exec|execSync)\s*\(/;
const EXEC_CP_RE = /\b(?:child_process|childProcess|cp)\.(?:exec|execSync)\s*\(/;
const SHELL_TRUE_RE = /\bshell\s*:\s*true\b/;
const SPAWN_CALL_RE = /\b(?:spawn|spawnSync|execFile|execFileSync)\s*\(/;
const INTERP_RE = /\$\{|['"`]\s*\+|\+\s*['"`]/;

const FS_REQ_RE = /\bfs(?:\.promises)?\.(?:readFile|readFileSync|createReadStream|createWriteStream|writeFile|writeFileSync|unlink|unlinkSync|readdir|readdirSync|rm|rmSync)\s*\([^)]*\breq\.(?:params|query|body)\b/;
const SEND_REQ_RE = /\bres\.(?:sendFile|download)\s*\([^)]*\breq\.(?:params|query|body)\b/;
const PATH_REQ_RE = /\bpath\.(?:join|resolve)\s*\([^)]*\breq\.(?:params|query|body)\b/;
const PATH_GUARD_RE = /basename|sanitize|normalize|startsWith|isInside|isSubPath/i;

const REDIRECT_PATHS = ['/', '/login', '/logout', '/signin', '/auth/login'];
const REDIRECT_PARAMS = ['url', 'next', 'redirect', 'redirect_uri', 'returnUrl', 'return_to', 'callbackUrl', 'continue', 'to'];

function* codeLines(ctx) {
  for (const file of ctx.corpus) {
    if (file.isTest || TOOL_PATH_RE.test(file.rel)) continue;
    for (let i = 0; i < file.lines.length; i += 1) {
      const line = file.lines[i];
      if (line.length > 2000) continue;
      const trimmed = line.trim();
      if (!trimmed || COMMENT_RE.test(trimmed)) continue;
      yield { file, index: i, line };
    }
  }
}

function windowText(file, from, to) {
  return file.lines.slice(Math.max(0, from), to + 1).join('\n');
}

function escapeRe(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function enclosingFunctionName(file, index) {
  const lines = file.lines || [];
  for (let i = Math.min(index, lines.length - 1); i >= Math.max(0, index - 40); i -= 1) {
    const line = lines[i].trim();
    if (!line || COMMENT_RE.test(line)) continue;
    const fn = /^(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/.exec(line);
    if (fn) return fn[1];
    const method = /^(?:(?:public|private|protected|static|async|readonly|override|export)\s+)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::[^={;]+)?\{/.exec(line);
    if (method && !/^(?:if|for|while|switch|catch|with)$/.test(method[1])) return method[1];
    const arrow = /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(/.exec(line);
    if (arrow) return arrow[1];
  }
  return '';
}

function isFunctionReferenced(ctx, name, sourceFile) {
  if (!name) return true;
  const callRe = new RegExp('(?:^|[^A-Za-z0-9_$])' + escapeRe(name) + '\\s*\\(');
  const localMemberRe = new RegExp(
    '(?:^|[^A-Za-z0-9_$])(?:this|super)\\s*\\??\\.\\s*' + escapeRe(name) + '\\s*\\('
  );
  const defRe = new RegExp(
    '^(?:export\\s+)?(?:(?:async\\s+)?function\\s+|(?:(?:public|private|protected|static|async|readonly|override|export)\\s+)*)' +
      escapeRe(name) +
      '\\s*\\('
  );
  const varDefRe = new RegExp('^(?:export\\s+)?(?:const|let|var)\\s+' + escapeRe(name) + '\\b');
  for (const file of ctx.corpus || []) {
    if (file.isTest) continue;
    for (const line of file.lines || []) {
      const trimmed = line.trim();
      if (!trimmed || COMMENT_RE.test(trimmed)) continue;
      if (!callRe.test(trimmed)) continue;
      if (localMemberRe.test(trimmed)) continue;
      if (defRe.test(trimmed) || varDefRe.test(trimmed)) continue;
      return true;
    }
  }
  return false;
}

function extractEnvNames(text) {
  const names = new Set();
  const patterns = [
    /(?:process\.env|import\.meta\.env|env)(?:\.([A-Z][A-Z0-9_]*)|\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\])/g,
    /\.get\(\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\)/g,
  ];
  for (const re of patterns) {
    let m = re.exec(text);
    while (m) {
      const name = m[1] || m[2];
      if (name) names.add(name);
      m = re.exec(text);
    }
  }
  return Array.from(names);
}

function lineBraceDelta(line) {
  let delta = 0;
  let quote = '';
  let escaped = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '/' && line[i + 1] === '/') break;
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      continue;
    }
    if (ch === '{') delta += 1;
    else if (ch === '}') delta -= 1;
  }
  return delta;
}

function tlsFindingContext(item) {
  const lines = item.file.lines || [];
  let condition = '';
  for (let i = item.index - 1; i >= Math.max(0, item.index - 60); i -= 1) {
    const line = lines[i].trim();
    if (!line || COMMENT_RE.test(line)) continue;
    const match = /\bif\s*\((.+)\)\s*\{?\s*$/.exec(line);
    if (!match) continue;
    let depth = 0;
    for (let j = i; j < item.index; j += 1) depth += lineBraceDelta(lines[j]);
    if (depth > 0) {
      condition = match[1].trim();
      break;
    }
  }
  if (!condition && /\?[^:]+:/.test(item.line)) condition = item.line.trim();

  let context = condition;
  const ids = new Set();
  const idRe = /\b([A-Za-z_$][\w$]*)\b/g;
  let m = idRe.exec(condition);
  while (m) {
    ids.add(m[1]);
    m = idRe.exec(condition);
  }
  for (let i = item.index - 1; i >= Math.max(0, item.index - 30); i -= 1) {
    const line = lines[i].trim();
    if (!line || COMMENT_RE.test(line) || context.includes(line)) continue;
    for (const id of Array.from(ids)) {
      const assign = new RegExp(
        '^(?:(?:export\\s+)?(?:const|let|var)\\s+)?' + escapeRe(id) + '\\s*(?::[^=;]+)?=\\s*(.+?);?\\s*$'
      ).exec(line);
      if (!assign) continue;
      context += '\n' + line;
      let nm = idRe.exec(assign[1]);
      while (nm) {
        ids.add(nm[1]);
        nm = idRe.exec(assign[1]);
      }
      break;
    }
  }
  const envNames = extractEnvNames(context);
  if (/NODE_TLS_REJECT_UNAUTHORIZED/.test(item.line) && !envNames.includes('NODE_TLS_REJECT_UNAUTHORIZED')) {
    envNames.push('NODE_TLS_REJECT_UNAUTHORIZED');
  }
  return { condition, envNames };
}

function findTlsConfigEvidence(ctx, envNames) {
  const out = [];
  if (!envNames.length || !ctx || !Array.isArray(ctx.corpus)) return out;
  for (const file of ctx.corpus) {
    if (file.isTest || TOOL_PATH_RE.test(file.rel)) continue;
    const configLike =
      /^(?:\.[^/]*env|docker-compose|compose\.ya?ml|render\.ya?ml|railway\.(?:json|toml)|fly\.toml)/i.test(file.rel) ||
      /(?:^|\/)(?:docker-compose[^/]*\.ya?ml|compose\.ya?ml|render\.ya?ml|railway\.(?:json|toml)|fly\.toml)$/i.test(file.rel);
    if (!configLike) continue;
    for (let i = 0; i < file.lines.length; i += 1) {
      const line = String(file.lines[i] || '').trim();
      if (!line || COMMENT_RE.test(line)) continue;
      for (const name of envNames) {
        if (!line.includes(name)) continue;
        if (/\b(?:false|0)\b|rejectUnauthorized/i.test(line)) {
          out.push({
            rel: file.rel,
            line: i + 1,
            text: line.slice(0, 120),
            sample: /(?:sample|example|template)/i.test(file.rel),
          });
          break;
        }
      }
    }
  }
  return out;
}

function hasChildProcess(file) {
  if (file.cpFlag === undefined) file.cpFlag = file.lines.some((l) => /child_process/.test(l));
  return file.cpFlag;
}

function execArg(line) {
  const m = EXEC_BARE_RE.exec(line) || EXEC_CP_RE.exec(line);
  if (!m) return null;
  return line.slice(m.index + m[0].length);
}

function classifyExecArg(arg) {
  const a = arg.trimStart();
  if (/^`[^`]*\$\{/.test(a)) return 'dynamic';
  if (/^(['"])[^'"]*\1\s*\+/.test(a)) return 'dynamic';
  if (/^[A-Za-z_$][\w$.]*\s*[,)]/.test(a)) return 'variable';
  return null;
}

function cspIssues(csp) {
  const directives = {};
  for (const part of csp.split(';')) {
    const tokens = part.trim().split(/\s+/);
    if (tokens[0]) directives[tokens[0].toLowerCase()] = tokens.slice(1);
  }
  const script = directives['script-src'] || directives['default-src'] || [];
  const strict = script.some((v) => /^'(?:nonce-|sha256-|sha384-|sha512-)/.test(v) || v === "'strict-dynamic'");
  const issues = [];
  if (!directives['script-src'] && !directives['default-src']) {
    issues.push({ severity: 'medium', text: 'no script-src or default-src is set' });
  }
  if (script.includes("'unsafe-inline'") && !strict) {
    issues.push({ severity: 'medium', text: "script-src allows 'unsafe-inline'" });
  }
  if (script.includes("'unsafe-eval'")) {
    issues.push({ severity: 'medium', text: "script-src allows 'unsafe-eval'" });
  }
  if (script.includes('*') || script.includes('http:') || script.includes('data:')) {
    issues.push({ severity: 'medium', text: 'script-src allows a wildcard, http: or data: source' });
  }
  if (!directives['object-src'] && !directives['default-src']) {
    issues.push({ severity: 'low', text: 'object-src is not restricted' });
  }
  if (!directives['base-uri']) {
    issues.push({ severity: 'low', text: 'base-uri is not set' });
  }
  return issues;
}

function createTests(h) {
  const { finding, outcome, na, headerFix, hasAny } = h;

  const at = (item, data) =>
    finding(
      Object.assign(
        { file: item.file.rel, line: item.index + 1, evidence: item.line.trim().slice(0, 180) },
        data
      )
    );

  return [
    {
      id: 'jwt-hardening',
      title: 'JWTs are signed and verified safely',
      category: 'Auth',
      level: 'basic',
      severity: 'high',
      kind: 'static',
      owasp: 'A02:2021 Cryptographic Failures',
      cwe: 'CWE-347',
      why: 'A JWT check that accepts any algorithm, skips expiry or uses a literal secret lets attackers forge or reuse tokens.',
      fixTitle: 'Harden JWT signing and verification',
      run: async (ctx) => {
        if (!hasAny(ctx.deps.names, JWT_LIBS)) return na('Not applicable: no JWT library is a dependency of this project.');
        const findings = [];
        const unusedHelpers = [];
        for (const item of codeLines(ctx)) {
          const line = item.line;
          if (JWT_NONE_RE.test(line)) {
            findings.push(
              at(item, {
                severity: 'high',
                title: 'JWT allows the none algorithm',
                detail: 'A token with no signature would be accepted.',
                fix: 'Pin a real algorithm list, for example { algorithms: ["HS256"] }, and never include none.',
              })
            );
          }
          if (JWT_IGNORE_EXP_RE.test(line)) {
            findings.push(
              at(item, {
                severity: 'high',
                confidence: 'review',
                title: 'JWT expiry is ignored',
                detail:
                  'ignoreExpiration: true disables expiry in this verification call. If the token is only inspected here and a later verify enforces expiry, the risk may be limited; otherwise a stolen token never stops working.',
                fix: 'Remove ignoreExpiration and keep short expiry times with a refresh flow.',
              })
            );
          }
          if (JWT_LITERAL_RE.test(line)) {
            findings.push(
              at(item, {
                severity: 'high',
                title: 'JWT secret is written in the code',
                detail: 'Anyone with the source can forge tokens.',
                fix: 'Read the secret from an environment variable, use at least 32 random bytes, and rotate it.',
              })
            );
          }
          if (JWT_VERIFY_RE.test(line) && !/algorithms/.test(windowText(item.file, item.index, item.index + 10))) {
            const fn = enclosingFunctionName(item.file, item.index);
            const utilityFile =
              /(?:^|\/)(?:utils?|helpers?|lib)\//.test(item.file.rel) ||
              /\.(?:util|utils|helper)\.[cm]?[jt]sx?$/i.test(item.file.rel);
            if (fn && utilityFile && !isFunctionReferenced(ctx, fn, item.file)) {
              unusedHelpers.push(fn + ' (' + item.file.rel + ')');
              continue;
            }
            findings.push(
              at(item, {
                severity: 'medium',
                confidence: 'review',
                title: 'jwt.verify does not pin the allowed algorithms',
                detail:
                  'Without a pinned list, algorithm confusion attacks are possible when the same key is used with different algorithms. If the algorithm is pinned in shared config, or only one symmetric secret is used, this is hardening rather than a confirmed flaw.' +
                  (fn ? ' This call is inside ' + fn + '().' : ''),
                fix: 'Pass { algorithms: ["HS256"] } (or your algorithm) to the verify call.',
              })
            );
          }
        }
        const result = outcome(findings);
        if (unusedHelpers.length) {
          const count = findings.length
            ? findings.length + ' finding' + (findings.length === 1 ? '' : 's') + '. '
            : '';
          result.reason =
            count +
            'Ignored jwt.verify in unreferenced helper ' +
            unusedHelpers.join(', ') +
            ' because no code in the scanned source calls it.';
        }
        return result;
      },
    },
    {
      id: 'tls-verify',
      title: 'TLS certificate checks are not disabled',
      category: 'Universal',
      level: 'basic',
      severity: 'medium',
      kind: 'static',
      owasp: 'A02:2021 Cryptographic Failures',
      cwe: 'CWE-295',
      why: 'Turning off certificate checks allows anyone on the network path to read and change HTTPS traffic.',
      fixTitle: 'Re-enable TLS certificate verification',
      run: async (ctx) => {
        const findings = [];
        for (const item of codeLines(ctx)) {
          if (!TLS_RES.some((re) => re.test(item.line))) continue;
          const info = tlsFindingContext(item);
          const evidence = findTlsConfigEvidence(ctx, info.envNames);
          const active = evidence.filter((e) => !e.sample);
          const samples = evidence.filter((e) => e.sample);
          let title = 'TLS certificate verification is switched off';
          let detail = 'Connections made with this setting accept forged certificates.';
          let confidence = 'confirmed';
          let fix = 'Remove the override and trust the right certificate authority instead (for example with the ca option).';
          if (info.condition) {
            const condition = info.condition.replace(/\s+/g, ' ').slice(0, 140);
            title = active.length
              ? 'TLS certificate verification is disabled by deployment config'
              : 'TLS certificate verification can be disabled by configuration';
            detail =
              'This line turns off certificate checks only when `' +
              condition +
              '` is true' +
              (info.envNames.length ? ' (via ' + info.envNames.join(', ') + ')' : '') +
              '. It is an opt-in escape hatch, not an unconditional disable.';
            if (active.length) {
              detail += ' The scanned deployment config enables it at ' + active[0].rel + ':' + active[0].line + '.';
            } else if (samples.length) {
              detail += ' A sample or example config mentions it; check that production does not enable it.';
            } else {
              detail += ' No deployment config in the scanned files enables it.';
            }
            confidence = active.length ? 'confirmed' : 'review';
            fix = 'Remove this opt-out, or limit it to a trusted development environment. Trust the correct CA bundle instead of disabling rejectUnauthorized.';
          } else if (info.envNames.length) {
            title = 'TLS certificate verification is disabled by configuration';
            detail =
              'This code disables certificate checks when it runs using ' +
              info.envNames.join(', ') +
              '. Connections made with this setting accept forged certificates.';
            if (active.length) detail += ' The scanned config sets it at ' + active[0].rel + ':' + active[0].line + '.';
          }
          findings.push(at(item, { severity: 'medium', confidence, title, detail, fix }));
        }
        return outcome(findings);
      },
    },
    {
      id: 'weak-random',
      title: 'Tokens and secrets do not use Math.random',
      category: 'Auth',
      level: 'medium',
      severity: 'medium',
      kind: 'static',
      owasp: 'A02:2021 Cryptographic Failures',
      cwe: 'CWE-338',
      why: 'Math.random is predictable, so tokens built from it can be guessed.',
      fixTitle: 'Use crypto for tokens and secrets',
      run: async (ctx) => {
        const findings = [];
        for (const item of codeLines(ctx)) {
          if (!RANDOM_RE.test(item.line)) continue;
          if (!WORD_RE.test(windowText(item.file, item.index - 5, item.index + 5))) continue;
          findings.push(
            at(item, {
              severity: 'medium',
              title: 'Math.random is used near a token or secret',
              detail: 'The output of Math.random can be predicted from earlier values.',
              fix: 'Use crypto.randomBytes(32).toString("hex") or crypto.randomUUID() for anything security related.',
            })
          );
        }
        return outcome(findings);
      },
    },
    {
      id: 'cookie-flags-code',
      title: 'Cookies set in code have safe flags',
      category: 'Auth',
      level: 'medium',
      severity: 'medium',
      kind: 'static',
      owasp: 'A05:2021 Security Misconfiguration',
      cwe: 'CWE-1004',
      why: 'HttpOnly, Secure and SameSite protect session cookies from theft and cross-site requests.',
      fixTitle: 'Set httpOnly, secure and sameSite on cookies',
      run: async (ctx) => {
        const findings = [];
        for (const item of codeLines(ctx)) {
          const line = item.line;
          if (COOKIE_CALL_RE.test(line) && !COOKIE_DEF_RE.test(line)) {
            const optionsText = cookieOptionsText(item.file, item.index);
            const secureFalse = SECURE_FALSE_RE.test(optionsText);
            const missing = COOKIE_FLAGS.filter((name) => !optionEnabled(optionsText, name) && !(name === 'secure' && secureFalse));
            if (missing.length) {
              findings.push(
                at(item, {
                  severity: SESSION_NAME_RE.test(line) ? 'medium' : 'low',
                  confidence: 'review',
                  title: 'Cookie set without ' + missing.join(', '),
                  detail: optionsText
                    ? 'The cookie options for this call were inspected, including local helper functions. Flags set to false do not count.'
                    : 'The options were not found next to this call. If they are built elsewhere, this may be a false alarm.',
                  fix: 'Pass { httpOnly: true, secure: true, sameSite: "lax" } to every cookie that carries a session.',
                })
              );
            }
            const sameSiteValue = optionValue(optionsText, 'sameSite');
            if (/\bnone\b/i.test(sameSiteValue) && !optionEnabled(optionsText, 'secure')) {
              findings.push(
                at(item, {
                  severity: 'medium',
                  title: 'SameSite=None cookie without Secure',
                  detail: 'Browsers reject SameSite=None cookies that are not Secure, and the cookie is exposed over plain http.',
                  fix: 'Set secure: true together with sameSite: "none", or use "lax".',
                })
              );
            }
            if (secureFalse) {
              findings.push(
                at(item, {
                  severity: 'medium',
                  confidence: 'review',
                  title: 'Cookie is configured with secure: false',
                  detail: 'The cookie is sent over plain http. This is fine only for local development.',
                  fix: 'Use secure: process.env.NODE_ENV === "production" so production always sends it over https only.',
                })
              );
            }
          }
        }
        for (const file of ctx.corpus) {
          if (file.isTest || TOOL_PATH_RE.test(file.rel)) continue;
          const importIndex = file.lines.findIndex((l) => /express-session/.test(l) && /require\s*\(|\bfrom\b/.test(l));
          if (importIndex === -1) continue;
          if (file.lines.some((l) => /\bstore\s*:/.test(l))) continue;
          findings.push(
            finding({
              severity: 'medium',
              confidence: 'review',
              title: 'express-session may use the default MemoryStore',
              detail: 'No store option was found in this file. The default store leaks memory and loses sessions on restart, so it is not meant for production.',
              file: file.rel,
              line: importIndex + 1,
              evidence: file.lines[importIndex].trim().slice(0, 180),
              fix: 'Configure a real store (Redis, a database store) in the session options. Ignore this if the store is set in another file.',
            })
          );
        }
        return outcome(findings);
      },
    },
    {
      id: 'command-injection',
      title: 'Shell commands are not built from variables',
      category: 'Universal',
      level: 'basic',
      severity: 'high',
      kind: 'static',
      owasp: 'A03:2021 Injection',
      cwe: 'CWE-78',
      why: 'If any part of a shell command comes from a user, an attacker can run their own commands.',
      fixTitle: 'Use execFile or spawn with argument arrays',
      run: async (ctx) => {
        const findings = [];
        for (const item of codeLines(ctx)) {
          if (!JS_SOURCE_RE.test(item.file.rel)) continue;
          if (!hasChildProcess(item.file)) continue;
          const line = item.line;
          const arg = execArg(line);
          if (arg !== null) {
            const kind = classifyExecArg(arg);
            if (kind === 'dynamic') {
              findings.push(
                at(item, {
                  severity: 'high',
                  title: 'Shell command is built with interpolation',
                  detail: 'The command text includes a value joined into the string. If that value can come from a user, this is command injection.',
                  fix: 'Use execFile or spawn with an argument array and no shell, and validate each value against an allowlist.',
                })
              );
            } else if (kind === 'variable') {
              findings.push(
                at(item, {
                  severity: 'medium',
                  confidence: 'review',
                  title: 'Shell command comes from a variable',
                  detail: 'If the variable holds text that a user can influence, this is command injection. If it is a constant, it is safe.',
                  fix: 'Use execFile or spawn with an argument array and no shell.',
                })
              );
            }
          }
          if (SHELL_TRUE_RE.test(line)) {
            const win = windowText(item.file, item.index - 5, item.index + 1);
            if (SPAWN_CALL_RE.test(win) && INTERP_RE.test(win)) {
              findings.push(
                at(item, {
                  severity: 'high',
                  title: 'spawn with shell: true and interpolated text',
                  detail: 'With shell: true the command line is parsed by the shell, so injected text can run extra commands.',
                  fix: 'Remove shell: true and pass the arguments as an array. Validate every value.',
                })
              );
            }
          }
        }
        return outcome(findings);
      },
    },
    {
      id: 'path-traversal',
      title: 'File paths are not built from request input',
      category: 'Universal',
      level: 'medium',
      severity: 'high',
      kind: 'static',
      owasp: 'A01:2021 Broken Access Control',
      cwe: 'CWE-22',
      why: 'A value such as ../../secret can escape the intended folder and read or overwrite other files.',
      fixTitle: 'Confine file access to an allowed folder',
      run: async (ctx) => {
        const findings = [];
        for (const item of codeLines(ctx)) {
          const line = item.line;
          if (PATH_GUARD_RE.test(windowText(item.file, item.index - 3, item.index + 3))) continue;
          if (FS_REQ_RE.test(line) || SEND_REQ_RE.test(line)) {
            findings.push(
              at(item, {
                severity: 'high',
                title: 'File access uses request input directly',
                detail: 'The path includes a value from the request, so ../ sequences can reach files outside the intended folder.',
                fix: 'Resolve the path, then check it still starts with the allowed base folder. Prefer ids mapped to files over raw file names.',
              })
            );
          } else if (PATH_REQ_RE.test(line)) {
            findings.push(
              at(item, {
                severity: 'high',
                confidence: 'review',
                title: 'Path is built from request input',
                detail: 'path.join and path.resolve do not stop ../ sequences. If the value is validated before this line, this is safe.',
                fix: 'After building the path, verify it starts with the allowed base folder, or use path.basename on the value.',
              })
            );
          }
        }
        return outcome(findings);
      },
    },
    {
      id: 'dyn-csp-quality',
      title: 'Live: Content-Security-Policy is strict enough',
      category: 'Universal',
      level: 'medium',
      severity: 'medium',
      kind: 'dynamic',
      owasp: 'A05:2021 Security Misconfiguration',
      cwe: 'CWE-693',
      why: 'A weak policy (unsafe-inline, wildcards) gives little protection against injected scripts.',
      fixTitle: 'Tighten the Content-Security-Policy',
      run: async (ctx) => {
        const csp = ctx.net.root.headers.get('content-security-policy') || '';
        if (!csp) return na('There is no Content-Security-Policy to evaluate. The header check reports a missing policy.');
        const findings = cspIssues(csp).map((issue) =>
          finding({
            severity: issue.severity,
            title: 'Content-Security-Policy weakness: ' + issue.text,
            detail: 'Checked on the target used for this run; a production host may differ, so check that too.',
            evidence: 'Content-Security-Policy: ' + csp.slice(0, 200),
            fix: headerFix(ctx.profile, 'a stricter Content-Security-Policy') + " Remove 'unsafe-inline' and 'unsafe-eval' (use nonces), avoid wildcards, and set object-src 'none' and base-uri 'self'.",
          })
        );
        return outcome(findings);
      },
    },
    {
      id: 'dyn-source-maps',
      title: 'Live: source maps are not public',
      category: 'Universal',
      level: 'medium',
      severity: 'low',
      kind: 'dynamic',
      owasp: 'A05:2021 Security Misconfiguration',
      cwe: 'CWE-540',
      why: 'Public source maps hand over your original, readable source code.',
      fixTitle: 'Stop publishing source maps',
      run: async (ctx) => {
        const scriptRe = /<script[^>]+src=["']([^"']+?\.(?:[cm]?js|jsx|tsx?))(?:\?[^"']*)?(?:#[^"']*)?["']/gi;
        const srcs = [];
        const seen = new Set();
        const addScript = (src) => {
          const value = String(src || '').trim();
          if (!value || srcs.length >= 8) return;
          let abs;
          try {
            abs = new URL(value, ctx.net.base);
          } catch (e) {
            return;
          }
          if (abs.host !== ctx.net.base.host) return;
          const key = abs.pathname + abs.search;
          if (seen.has(key)) return;
          seen.add(key);
          srcs.push(key);
        };
        for (const item of (ctx.crawl && ctx.crawl.scripts) || []) {
          if (item && item.src && !item.external) addScript(item.src);
        }
        for (const m of String(ctx.net.root.body || '').matchAll(scriptRe)) {
          addScript(m[1]);
        }
        if (!srcs.length) return na('No script files were found on the home page.');
        const findings = [];
        let checked = 0;
        for (const src of srcs) {
          let abs;
          try {
            abs = new URL(src, ctx.net.base);
          } catch (e) {
            continue;
          }
          if (abs.host !== ctx.net.base.host) continue;
          if (INTERNAL_ASSET_RE.test(abs.pathname)) continue;
          checked += 1;
          let res;
          try {
            res = await ctx.net.client.request(abs.pathname + '.map');
          } catch (e) {
            continue;
          }
          if (res.status === 200 && res.body.includes('"sources"') && /"version"\s*:\s*3/.test(res.body)) {
            findings.push(
              finding({
                severity: 'low',
                title: abs.pathname + '.map is publicly readable',
                detail: 'The source map exposes the original source code of the script.',
                evidence: 'GET ' + abs.pathname + '.map -> 200 (content not stored)',
                fix: 'Disable production source maps in the bundler, or upload them only to your error tracker and do not deploy them.',
              })
            );
          }
        }
        if (!checked) return na('Only framework-internal or cross-origin scripts were found on the home page, so application source maps were not checked.');
        return outcome(findings);
      },
    },
    {
      id: 'dyn-open-redirect',
      title: 'Live: no open redirect on common login and logout paths',
      category: 'Universal',
      level: 'medium',
      severity: 'medium',
      kind: 'dynamic',
      owasp: 'A01:2021 Broken Access Control',
      cwe: 'CWE-601',
      why: 'An open redirect lets attackers send victims to a fake site from a link that starts on your domain.',
      fixTitle: 'Only redirect to relative paths or an allowlist',
      run: async (ctx) => {
        const evil = 'https://' + EVIL_HOST;
        const query = new URLSearchParams();
        for (const name of REDIRECT_PARAMS) query.set(name, evil);
        const findings = [];
        for (const p of REDIRECT_PATHS) {
          let res;
          try {
            res = await ctx.net.client.request(p + '?' + query.toString());
          } catch (e) {
            continue;
          }
          const location = res.headers.get('location') || '';
          const dest = location.toLowerCase().replace(/^https?:/, '');
          if (res.status >= 300 && res.status < 400 && dest.indexOf('//' + EVIL_HOST) === 0) {
            findings.push(
              finding({
                severity: 'medium',
                title: 'GET ' + p + ' redirects to an address taken from the URL',
                detail: 'A request with ' + evil + ' in a redirect parameter was answered with a redirect to it.',
                evidence: 'GET ' + p + ' -> ' + res.status + ', Location: ' + location.slice(0, 120),
                fix: 'Only redirect to relative paths, or compare the target host to a fixed allowlist before redirecting.',
              })
            );
          }
        }
        return outcome(findings);
      },
    },
  ];
}

module.exports = { createTests };