'use strict';

const COMMENT_RE = /^(?:\/\/|\*|\/\*|#|<!--)/;
const TOOL_PATH_RE = /(?:^|\/)services\/security\//;
const EVIL_ORIGIN = 'https://evil.example';
const MAX_ORIGINS = 3;
const API_URL_RE = /api|graphql|trpc/i;
const RISKY_HANDLER_RE = /\b(?:CacheFirst|StaleWhileRevalidate)\b/;
const FALLBACK_HANDLER_RE = /\bNetworkFirst\b/;

function createTests(h) {
  const { finding, outcome, skip, na, makeClient, errorSignatures } = h;

  return [
    {
      id: 'dyn-api-server',
      title: 'Live: the API server sends safe headers and CORS',
      category: 'Universal',
      level: 'medium',
      severity: 'medium',
      kind: 'dynamic',
      owasp: 'A05:2021 Security Misconfiguration',
      cwe: 'CWE-693',
      why: 'The API usually runs on its own address, so its headers, CORS policy and error pages have to be checked there and not only on the web page.',
      fixTitle: 'Harden the API server headers, CORS and error pages',
      run: async (ctx) => {
        const baseOrigin = ctx.net.base.origin;
        const crawled = ctx.crawl && Array.isArray(ctx.crawl.origins) ? ctx.crawl.origins : [];
        const origins = crawled.filter((origin) => origin !== baseOrigin).slice(0, MAX_ORIGINS);
        if (!origins.length) {
          if (ctx.backendUnavailable) {
            return skip('The backend was expected but did not answer, so its headers, CORS and error pages were not checked. ' + ctx.backendUnavailable);
          }
          return na('No separate API server was found next to the app, so only the app origin was checked.');
        }

        const findings = [];
        let reached = 0;
        for (const origin of origins) {
          const client = makeClient(origin, ctx.say);
          let root;
          try {
            root = await client.request('/');
          } catch (e) {
            continue;
          }
          reached += 1;

          const powered = root.headers.get('x-powered-by');
          if (powered) {
            findings.push(
              finding({
                severity: 'low',
                title: 'API server ' + origin + ' announces "' + powered + '"',
                detail: 'The framework is announced on every response.',
                evidence: 'X-Powered-By: ' + powered,
                fix: 'Express: app.disable("x-powered-by") or use helmet.',
              })
            );
          }
          if ((root.headers.get('x-content-type-options') || '').toLowerCase() !== 'nosniff') {
            findings.push(
              finding({
                severity: 'low',
                title: 'API server ' + origin + ' does not send X-Content-Type-Options',
                detail: 'Without nosniff the browser may treat API responses as a different content type.',
                evidence: 'GET / -> ' + root.status + ', header absent',
                fix: 'Use helmet: app.use(helmet()) on the API server.',
              })
            );
          }

          try {
            const cors = await client.request('/', { headers: { Origin: EVIL_ORIGIN } });
            const allow = cors.headers.get('access-control-allow-origin');
            const creds = /true/i.test(cors.headers.get('access-control-allow-credentials') || '');
            if (allow === EVIL_ORIGIN) {
              findings.push(
                finding({
                  severity: creds ? 'high' : 'medium',
                  title: 'API server ' + origin + ' reflects any Origin' + (creds ? ' and allows credentials' : ''),
                  detail: 'A request from ' + EVIL_ORIGIN + ' was allowed.',
                  evidence: 'Access-Control-Allow-Origin: ' + allow + (creds ? ', Access-Control-Allow-Credentials: true' : ''),
                  fix: 'Compare the Origin to a fixed allowlist of your own front-end origins.',
                })
              );
            } else if (allow === '*' && creds) {
              findings.push(
                finding({
                  severity: 'high',
                  title: 'API server ' + origin + ' answers * together with credentials',
                  detail: 'This combination is invalid and shows a misconfigured policy.',
                  evidence: 'Access-Control-Allow-Origin: *',
                  fix: 'Use an explicit origin list.',
                })
              );
            } else if (allow === 'null') {
              findings.push(
                finding({
                  severity: 'medium',
                  title: 'API server ' + origin + ' trusts the null origin',
                  detail: 'Sandboxed pages and local files send Origin: null.',
                  evidence: 'Access-Control-Allow-Origin: null',
                  fix: 'Remove null from the allowlist.',
                })
              );
            }
          } catch (e) {
            /* the CORS probe is optional */
          }

          try {
            const bad = await client.request('/%E0%A4%A');
            if (errorSignatures.some((re) => re.test(bad.body))) {
              findings.push(
                finding({
                  severity: 'medium',
                  confidence: 'review',
                  title: 'API server ' + origin + ' returns a stack trace on a malformed request',
                  detail: 'Express shows stack traces unless NODE_ENV is production. If production runs with NODE_ENV=production, this goes away.',
                  evidence: 'GET /%E0%A4%A -> ' + bad.status + ' with stack trace markers',
                  fix: 'Set NODE_ENV=production in production and add an error handler that returns a generic message and logs the details on the server.',
                })
              );
            }
          } catch (e) {
            /* the error probe is optional */
          }
        }

        if (!reached) return skip('The API server did not answer the extra checks.');
        return outcome(findings);
      },
    },
    {
      id: 'pwa-sw-cache',
      title: 'The service worker does not cache private API responses',
      category: 'Frontend',
      level: 'medium',
      severity: 'medium',
      kind: 'static',
      owasp: 'A04:2021 Insecure Design',
      cwe: 'CWE-524',
      why: 'A service worker that caches API responses can leave private data on the device after logout, or show one user data that belongs to another.',
      fixTitle: 'Stop caching authenticated API responses in the service worker',
      run: async (ctx) => {
        const findings = [];
        let seen = false;
        for (const file of ctx.corpus) {
          if (file.isTest || TOOL_PATH_RE.test(file.rel)) continue;
          const start = file.lines.findIndex((l) => l.length < 2000 && /\bruntimeCaching\b/.test(l));
          if (start === -1) continue;
          seen = true;
          for (let i = start; i < file.lines.length; i += 1) {
            const line = file.lines[i];
            if (line.length > 2000) continue;
            const trimmed = line.trim();
            if (!trimmed || COMMENT_RE.test(trimmed)) continue;
            if (!/\burlPattern\b/.test(line) || !API_URL_RE.test(line)) continue;
            const rule = [line];
            for (let j = i + 1; j < Math.min(file.lines.length, i + 8); j += 1) {
              if (/\burlPattern\b/.test(file.lines[j])) break;
              rule.push(file.lines[j]);
            }
            const text = rule.join('\n');
            if (RISKY_HANDLER_RE.test(text)) {
              findings.push(
                finding({
                  severity: 'medium',
                  confidence: 'review',
                  title: 'API responses are served from the service worker cache first',
                  detail: 'A cache-first rule on an API path can show stale or another user data, and keeps private data on the device after logout.',
                  file: file.rel,
                  line: i + 1,
                  evidence: trimmed.slice(0, 180),
                  fix: 'Use NetworkOnly for authenticated API paths, or clear the cache on logout. Cache only public, non-user data.',
                })
              );
            } else if (FALLBACK_HANDLER_RE.test(text)) {
              findings.push(
                finding({
                  severity: 'low',
                  confidence: 'review',
                  title: 'API responses are kept in the service worker cache as an offline fallback',
                  detail: 'Cached API responses stay on the device. If they hold private data, they remain readable after logout.',
                  file: file.rel,
                  line: i + 1,
                  evidence: trimmed.slice(0, 180),
                  fix: 'Clear the API cache on logout, or exclude authenticated routes from caching.',
                })
              );
            }
          }
        }
        if (!seen) return na('Not applicable: no service worker runtime caching rules were found.');
        return outcome(findings);
      },
    },
  ];
}

module.exports = { createTests };