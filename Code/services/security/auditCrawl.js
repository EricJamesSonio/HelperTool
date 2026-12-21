'use strict';

const sidecar = require('./crawler/sidecar');

const MAX_LIST = 40;
const INTERNAL_ENDPOINT_RE =
  /(?:^|\/)(?:__nextjs[^/?#]*|_next(?:\/|$)|__next(?:\/|$)|_nuxt(?:\/|$)|__nuxt[^/?#]*|@vite(?:\/|$)|@react-refresh(?:\/|$)|__webpack_hmr(?:\/|$))/i;

function isInternalEndpoint(url) {
  try {
    return INTERNAL_ENDPOINT_RE.test(new URL(url).pathname);
  } catch (e) {
    return INTERNAL_ENDPOINT_RE.test(String(url));
  }
}

function pathOf(url) {
  try {
    const u = new URL(url);
    return u.pathname + (u.search ? '?...' : '');
  } catch (e) {
    return String(url);
  }
}

async function crawlTarget(ctx, options) {
  const base = ctx.net.base;
  const origins = [base.origin];
  const extra = options && Array.isArray(options.extraOrigins) ? options.extraOrigins : [];
  for (const origin of extra) {
    if (origins.indexOf(origin) === -1) origins.push(origin);
  }
  ctx.say('Crawling ' + base.origin + ' with read-only GET requests (' + origins.length + ' allowed origin' + (origins.length === 1 ? '' : 's') + ').');
  let last = '';
  try {
    const out = await sidecar.run(
      'crawl',
      { baseUrl: base.href, allowedOrigins: origins, limits: {} },
      {
        timeoutMs: 150000,
        onProgress: (p) => {
          if (p && p.message && p.message !== last) {
            last = p.message;
            ctx.say('Crawl: ' + p.message);
          }
        },
      }
    );
    const data = out.result || {};
    const rawEndpoints = Array.isArray(data.endpoints) ? data.endpoints : [];
    const internalEndpoints = rawEndpoints.filter((e) => isInternalEndpoint(e.url));
    const endpoints = rawEndpoints.filter((e) => !isInternalEndpoint(e.url));
    if (internalEndpoints.length) {
      ctx.say(
        'Crawler ignored ' +
          internalEndpoints.length +
          ' framework-internal endpoint' +
          (internalEndpoints.length === 1 ? '' : 's') +
          ' (for example ' +
          pathOf(internalEndpoints[0].url) +
          ').'
      );
    }
    ctx.say(
      'Crawl finished: ' +
        (data.pages || []).length +
        ' pages, ' +
        (data.forms || []).length +
        ' forms, ' +
        endpoints.length +
        ' API endpoints' +
        (internalEndpoints.length ? ' (' + internalEndpoints.length + ' framework-internal ignored)' : '') +
        ', ' +
        (data.requests || 0) +
        ' requests.'
    );
    return Object.assign({}, data, { endpoints, internalEndpoints, launcher: out.launcher });
  } catch (e) {
    return { error: e && e.message ? e.message : String(e), code: e && e.code ? e.code : 'ERROR' };
  }
}

function summarize(crawl) {
  if (!crawl) return null;
  if (crawl.error) return { error: crawl.error };
  const pages = Array.isArray(crawl.pages) ? crawl.pages : [];
  const endpoints = Array.isArray(crawl.endpoints) ? crawl.endpoints : [];
  const publicEndpoints = endpoints.filter((e) => e.status === 200 && e.json && !e.protected);
  return {
    launcher: crawl.launcher || '',
    requests: crawl.requests || 0,
    durationMs: crawl.durationMs || 0,
    truncated: !!crawl.truncated,
    spa: !!crawl.spa,
    origins: crawl.origins || [],
    counts: {
      pages: pages.length,
      forms: (crawl.forms || []).length,
      scripts: (crawl.scripts || []).length,
      endpoints: endpoints.length,
      publicEndpoints: publicEndpoints.length,
      params: (crawl.params || []).length,
      probes: (crawl.probes || []).length,
      jsFiles: crawl.jsFiles || 0,
    },
    pages: pages.slice(0, MAX_LIST).map((p) => ({ url: p.url, status: p.status, title: p.title || '' })),
    endpoints: endpoints.slice(0, MAX_LIST).map((e) => ({ url: e.url, status: e.status, protected: !!e.protected, json: !!e.json })),
  };
}

function createTests(deps) {
  const { finding, outcome, skip, na, headerFix } = deps;

  function unavailable(ctx) {
    if (!ctx.crawl) return skip('The crawler did not run.');
    if (ctx.crawl.error) return Object.assign(skip('The crawler could not run: ' + ctx.crawl.error), { reasonCode: 'crawler' });
    return null;
  }

  function probeTest(def) {
    return {
      id: def.id,
      title: def.title,
      category: def.category,
      level: def.level,
      severity: def.severity,
      kind: 'dynamic',
      owasp: def.owasp,
      cwe: def.cwe,
      why: def.why,
      fixTitle: def.fixTitle,
      run: async (ctx) => {
        const bad = unavailable(ctx);
        if (bad) return bad;
        const tested = Number((ctx.crawl.stats || {})[def.statKey] || 0);
        const hits = (ctx.crawl.probes || []).filter((p) => p.kind === def.probeKind);
        if (!hits.length) {
          if (!tested) return na(def.noneText);
          return Object.assign(outcome([]), { reason: 'Sent ' + tested + ' probe request' + (tested === 1 ? '' : 's') + ' and found nothing.' });
        }
        return outcome(
          hits.slice(0, 30).map((p) =>
            finding({
              severity: p.severity || def.severity,
              confidence: p.confidence || 'confirmed',
              title: p.title || def.title,
              detail: p.detail || def.why,
              evidence: p.evidence || '',
              fix: def.fix,
            })
          )
        );
      },
    };
  }

  const probeDefs = [
    {
      id: 'crawl-sensitive-extra',
      title: 'Crawl: more secret and backup files are not served',
      category: 'Exposure',
      level: 'basic',
      severity: 'high',
      owasp: 'A05:2021 Security Misconfiguration',
      cwe: 'CWE-538',
      why: 'Backups, key files and manifests that are served to the public hand over credentials and internals.',
      fixTitle: 'Stop serving backup and key files',
      probeKind: 'sensitive-path',
      statKey: 'paths',
      noneText: 'No extra paths were probed.',
      fix: 'Serve only the public build folder, deny dotfiles and backup extensions in the web server, and rotate anything that was exposed.',
    },
    {
      id: 'crawl-xss',
      title: 'Crawl: reflected input is escaped on the pages found',
      category: 'Frontend',
      level: 'medium',
      severity: 'high',
      owasp: 'A03:2021 Injection',
      cwe: 'CWE-79',
      why: 'Reflected input that is not escaped lets an attacker run scripts through a crafted link.',
      fixTitle: 'Escape reflected input on every page',
      probeKind: 'xss',
      statKey: 'xss',
      noneText: 'No query parameters or GET forms were found to test.',
      fix: 'Escape output with your template engine default escaping, avoid raw HTML helpers, and add a Content-Security-Policy.',
    },
    {
      id: 'crawl-open-redirect',
      title: 'Crawl: redirect parameters only accept safe targets',
      category: 'Injection',
      level: 'medium',
      severity: 'medium',
      owasp: 'A01:2021 Broken Access Control',
      cwe: 'CWE-601',
      why: 'An open redirect makes phishing links look like they belong to your site.',
      fixTitle: 'Restrict redirect targets',
      probeKind: 'redirect',
      statKey: 'redirect',
      noneText: 'No redirect-style parameters (next, url, redirect and similar) were found.',
      fix: 'Redirect only to relative paths or to an allowlist of hosts.',
    },
    {
      id: 'crawl-error-leak',
      title: 'Crawl: malformed input does not expose stack traces',
      category: 'Exposure',
      level: 'medium',
      severity: 'medium',
      owasp: 'A05:2021 Security Misconfiguration',
      cwe: 'CWE-209',
      why: 'Stack traces show file paths, libraries and queries that help an attacker.',
      fixTitle: 'Hide stack traces from users',
      probeKind: 'error-leak',
      statKey: 'sqli',
      noneText: 'No parameters were found to send malformed input to.',
      fix: 'Run with NODE_ENV=production (or APP_DEBUG=false), return a generic error message and log the details on the server.',
    },
    {
      id: 'crawl-sqli-error',
      title: 'Crawl: parameters do not trigger database errors',
      category: 'Database',
      level: 'advanced',
      severity: 'high',
      owasp: 'A03:2021 Injection',
      cwe: 'CWE-89',
      why: 'Database error text after a single quote means the value is placed into a query without parameter binding.',
      fixTitle: 'Bind parameters in the queries behind these endpoints',
      probeKind: 'sqli',
      statKey: 'sqli',
      noneText: 'No query parameters were found to test.',
      fix: 'Use parameterized queries or the ORM query API for the endpoint, and validate the parameter type before it reaches the database.',
    },
    {
      id: 'crawl-traversal',
      title: 'Crawl: file-style parameters do not allow path traversal',
      category: 'Injection',
      level: 'advanced',
      severity: 'critical',
      owasp: 'A01:2021 Broken Access Control',
      cwe: 'CWE-22',
      why: 'Path traversal lets an attacker read files outside the intended folder.',
      fixTitle: 'Block path traversal in file parameters',
      probeKind: 'traversal',
      statKey: 'traversal',
      noneText: 'No file-style parameters (file, path, page, template and similar) were found.',
      fix: 'Resolve the path, check that it stays inside the allowed folder, or map ids to files instead of accepting paths.',
    },
  ];

  const tests = probeDefs.map(probeTest);

  tests.push({
    id: 'crawl-api-exposure',
    title: 'Crawl: API calls found in the scripts require login',
    category: 'Auth',
    level: 'medium',
    severity: 'medium',
    kind: 'dynamic',
    owasp: 'A01:2021 Broken Access Control',
    cwe: 'CWE-306',
    why: 'An API endpoint that returns data without credentials exposes that data to anyone who can reach the server.',
    fixTitle: 'Require authentication on the API endpoints that answer without login',
    run: async (ctx) => {
      const bad = unavailable(ctx);
      if (bad) return bad;
      const endpoints = ctx.crawl.endpoints || [];
      if (!endpoints.length) {
        if (ctx.backendUnavailable) {
          return skip('The backend was expected but did not answer, so no backend API calls could be checked.');
        }
        return na('No API calls were found in the page scripts.');
      }
      const open = endpoints.filter((e) => e.status === 200 && e.json && !e.protected);
      if (!open.length) {
        return Object.assign(outcome([]), { reason: endpoints.length + ' API endpoint' + (endpoints.length === 1 ? '' : 's') + ' found and none returned data without login.' });
      }
      return outcome(
        open.slice(0, 15).map((e) =>
          finding({
            severity: 'medium',
            confidence: 'review',
            title: 'API endpoint answers without login: ' + pathOf(e.url),
            detail: 'A plain GET without credentials returned 200 JSON. If this data is public by design, ignore this. If it is user data, add an auth check.',
            evidence: 'GET ' + pathOf(e.url) + ' -> ' + e.status + ' JSON (found in ' + (e.source || 'a script') + ')',
            fix: 'Add an authentication guard or middleware to this route and return 401 when there is no valid session or token.',
          })
        )
      );
    },
  });

  tests.push({
    id: 'crawl-forms',
    title: 'Crawl: HTML forms are protected',
    category: 'Auth',
    level: 'medium',
    severity: 'medium',
    kind: 'dynamic',
    owasp: 'A01:2021 Broken Access Control',
    cwe: 'CWE-352',
    why: 'Forms that post over http or without an anti-forgery token can be abused from other sites.',
    fixTitle: 'Protect forms with https and anti-forgery tokens',
    run: async (ctx) => {
      const bad = unavailable(ctx);
      if (bad) return bad;
      const forms = ctx.crawl.forms || [];
      if (!forms.length) return na('No HTML forms were found. Forms drawn by JavaScript are not seen by the crawler.');
      const out = [];
      for (const f of forms) {
        if (f.insecure) {
          out.push(
            finding({
              severity: 'high',
              title: 'Password form posts over plain http: ' + pathOf(f.action),
              detail: 'Passwords sent over http can be read on the network.',
              evidence: 'Form on ' + pathOf(f.page) + ' posts to ' + f.action,
              fix: 'Serve the site over https and post the form to an https address.',
            })
          );
        } else if (f.method === 'post' && !f.hasCsrf) {
          out.push(
            finding({
              severity: 'medium',
              confidence: 'review',
              title: 'POST form has no anti-forgery token field: ' + pathOf(f.action),
              detail: 'No hidden csrf or token field was found. SameSite cookies or a token header may cover this.',
              evidence: 'Form on ' + pathOf(f.page) + ' posts to ' + pathOf(f.action),
              fix: 'Add a CSRF token to the form (for example @csrf in Laravel, csurf or a double-submit cookie in Express), or rely on SameSite=Lax cookies plus an Origin check.',
            })
          );
        }
      }
      return outcome(out.slice(0, 20));
    },
  });

  tests.push({
    id: 'crawl-scripts-external',
    title: 'Crawl: external scripts use Subresource Integrity',
    category: 'Frontend',
    level: 'medium',
    severity: 'low',
    kind: 'dynamic',
    owasp: 'A08:2021 Software and Data Integrity Failures',
    cwe: 'CWE-353',
    why: 'If a third-party host is compromised, a script without an integrity hash can be swapped for malicious code.',
    fixTitle: 'Add integrity hashes to external scripts or self-host them',
    run: async (ctx) => {
      const bad = unavailable(ctx);
      if (bad) return bad;
      const external = (ctx.crawl.scripts || []).filter((s) => s.external);
      if (!external.length) return Object.assign(outcome([]), { reason: 'No external scripts were found on the crawled pages.' });
      const missing = external.filter((s) => !s.integrity);
      return outcome(
        missing.slice(0, 15).map((s) =>
          finding({
            severity: 'low',
            title: 'External script without an integrity hash',
            detail: 'The script is loaded from another host and the tag has no integrity attribute.',
            evidence: s.src.slice(0, 160),
            fix: 'Add integrity="sha384-..." and crossorigin="anonymous" to the tag, or self-host the file.',
          })
        )
      );
    },
  });

  tests.push({
    id: 'crawl-links-noopener',
    title: 'Crawl: links that open a new tab use noopener',
    category: 'Frontend',
    level: 'medium',
    severity: 'low',
    kind: 'dynamic',
    owasp: 'A05:2021 Security Misconfiguration',
    cwe: 'CWE-1022',
    why: 'Older browsers let the opened page control the original tab.',
    fixTitle: 'Add rel="noopener noreferrer" to target=_blank links',
    run: async (ctx) => {
      const bad = unavailable(ctx);
      if (bad) return bad;
      const links = ctx.crawl.unsafeLinks || [];
      return outcome(
        links.slice(0, 15).map((l) =>
          finding({
            severity: 'low',
            confidence: 'review',
            title: 'Link opens a new tab without noopener',
            detail: 'Modern browsers add noopener automatically, so this is mainly hardening.',
            evidence: 'On ' + pathOf(l.page) + ': ' + l.href,
            fix: 'Add rel="noopener noreferrer" to the link.',
          })
        )
      );
    },
  });

  tests.push({
    id: 'crawl-cookies',
    title: 'Crawl: cookies set on other pages have safe flags',
    category: 'Auth',
    level: 'medium',
    severity: 'medium',
    kind: 'dynamic',
    owasp: 'A05:2021 Security Misconfiguration',
    cwe: 'CWE-1004',
    why: 'HttpOnly, Secure and SameSite protect cookies from theft and cross-site requests.',
    fixTitle: 'Set HttpOnly, Secure and SameSite on every cookie',
    run: async (ctx) => {
      const bad = unavailable(ctx);
      if (bad) return bad;
      const homeNames = (ctx.net.root.setCookies || []).map((raw) => String(raw).split('=')[0].trim());
      const cookies = (ctx.crawl.cookies || []).filter((c) => homeNames.indexOf(c.name) === -1);
      if (!cookies.length) return na('No additional cookies were set on the crawled pages.');
      const secureNeeded = ctx.net.base.protocol === 'https:';
      const out = [];
      for (const c of cookies) {
        const missing = [];
        if (!c.httpOnly) missing.push('HttpOnly');
        if (secureNeeded && !c.secure) missing.push('Secure');
        if (!c.sameSite) missing.push('SameSite');
        if (!missing.length) continue;
        const session = /sess|token|auth|jwt|sid/i.test(c.name);
        out.push(
          finding({
            severity: session ? 'medium' : 'low',
            confidence: session ? 'confirmed' : 'review',
            title: 'Cookie "' + c.name + '" is missing ' + missing.join(', '),
            detail: session ? 'This looks like a session cookie.' : 'This may not be a session cookie, so check whether it matters.',
            evidence: 'Set-Cookie: ' + c.name + '=*** on ' + pathOf(c.page),
            fix: 'Set the flags where the cookie is created, for example httpOnly true, secure true and sameSite lax.',
          })
        );
      }
      return outcome(out);
    },
  });

  tests.push({
    id: 'crawl-headers-consistent',
    title: 'Crawl: security headers are sent on every page',
    category: 'Headers and transport',
    level: 'medium',
    severity: 'medium',
    kind: 'dynamic',
    owasp: 'A05:2021 Security Misconfiguration',
    cwe: 'CWE-693',
    why: 'A header that is only sent on some pages leaves the other pages unprotected.',
    fixTitle: 'Send the security headers on every response',
    run: async (ctx) => {
      const bad = unavailable(ctx);
      if (bad) return bad;
      const names = {
        csp: 'Content-Security-Policy',
        nosniff: 'X-Content-Type-Options',
        frame: 'X-Frame-Options or CSP frame-ancestors',
        referrer: 'Referrer-Policy',
      };
      const headers = ctx.crawl.headers || {};
      const out = [];
      for (const key of Object.keys(names)) {
        const stat = headers[key];
        if (!stat || !stat.have || !stat.lack || !stat.lack.length) continue;
        out.push(
          finding({
            severity: key === 'csp' || key === 'frame' ? 'medium' : 'low',
            title: names[key] + ' is missing on ' + stat.lack.length + ' page' + (stat.lack.length === 1 ? '' : 's'),
            detail: 'Other pages send it, so this looks like a gap in how the header is applied.',
            evidence: stat.lack.slice(0, 5).map(pathOf).join(', '),
            fix: headerFix(ctx.profile, names[key]),
          })
        );
      }
      return outcome(out);
    },
  });

  return tests;
}

module.exports = { crawlTarget, summarize, createTests, _internals: { isInternalEndpoint } };