'use strict';

const TOOL_PATH_RE = /(?:^|\/)services\/security\//;
const COMMENT_RE = /^(?:\/\/|\*|\/\*|#|<!--)/;
const JS_SOURCE_RE = /\.(?:[cm]?js|jsx|tsx?)$/i;
const HTML_SOURCE_RE = /\.(?:html?|xhtml|vue|svelte|jsx|tsx)$/i;
const SW_FILE_RE = /(?:^|\/)(?:sw|service[-_]?worker|serviceWorker|workbox-[\w-]+)\.(?:[cm]?[jt]s)$/i;

function windowText(file, index, before, after) {
  return file.lines.slice(Math.max(0, index - before), Math.min(file.lines.length, index + after + 1)).join('\n');
}

function electronApp(ctx) {
  const profile = ctx.profile || {};
  const caps = profile.capabilities || {};
  const deps = ctx.deps && ctx.deps.names ? ctx.deps.names : new Set();
  return !!(caps.electron || profile.appType === 'electron' || (profile.electron && profile.electron.present) || deps.has('electron'));
}

function offlineApp(ctx) {
  const profile = ctx.profile || {};
  const caps = profile.capabilities || {};
  const offline = profile.offline || {};
  return !!(caps.offline || caps.pwa || caps.serviceWorker || offline.pwa || offline.serviceWorker);
}

function hasServiceWorkerFiles(ctx) {
  for (const file of ctx.corpus) {
    if (file.isTest || TOOL_PATH_RE.test(file.rel)) continue;
    if (SW_FILE_RE.test(file.rel)) return true;
    if (file.lines.some((line) => line.length < 2000 && /\bnavigator\.serviceWorker\.register\s*\(/.test(line))) return true;
  }
  return false;
}

function createTests(h) {
  const { finding, outcome, na } = h;

  const at = (item, data) =>
    finding(
      Object.assign(
        { file: item.file.rel, line: item.index + 1, evidence: item.line.trim().slice(0, 180) },
        data
      )
    );

  return [
    {
      id: 'electron-window-config',
      title: 'Electron windows keep dangerous web preferences switched off',
      category: 'Electron',
      level: 'basic',
      severity: 'high',
      kind: 'static',
      owasp: 'A05:2021 Security Misconfiguration',
      cwe: 'CWE-693',
      why: 'Enabling Node, webviews or subframe integration in a renderer turns a page script bug into code execution on the user computer.',
      fixTitle: 'Disable dangerous BrowserWindow webPreferences',
      run: async (ctx) => {
        if (!electronApp(ctx)) return na('Not applicable: no Electron app was detected.');
        const rules = [
          {
            re: /\bwebviewTag\s*:\s*true\b/,
            severity: 'high',
            title: 'Electron webviewTag is enabled',
            detail: 'The <webview> tag runs a separate guest page that can request Node access and bypass normal navigation rules.',
            fix: 'Remove webviewTag: true. Use an isolated BrowserWindow or WebContentsView with a preload script and a strict allow-list.',
          },
          {
            re: /\bsandbox\s*:\s*false\b/,
            severity: 'medium',
            title: 'Electron renderer sandbox is disabled',
            detail: 'Without the Chromium sandbox, a renderer exploit has direct access to the operating system.',
            fix: 'Remove sandbox: false and keep sandbox: true on every BrowserWindow webPreferences.',
          },
          {
            re: /\bnodeIntegrationInSubFrames\s*:\s*true\b/,
            severity: 'high',
            title: 'Electron gives Node access to subframes',
            detail: 'Every iframe in the window gets Node integration, including third-party or remote frames.',
            fix: 'Set nodeIntegrationInSubFrames to false and load only trusted content in the window.',
          },
          {
            re: /\bnodeIntegrationInWorker\s*:\s*true\b/,
            severity: 'high',
            title: 'Electron gives Node access to web workers',
            detail: 'Worker scripts can reach Node APIs, so any injected worker code escapes the browser sandbox.',
            fix: 'Set nodeIntegrationInWorker to false and expose only narrow functions through contextBridge.',
          },
        ];
        const findings = [];
        for (const file of ctx.corpus) {
          if (file.isTest || TOOL_PATH_RE.test(file.rel) || !JS_SOURCE_RE.test(file.rel)) continue;
          for (let i = 0; i < file.lines.length; i += 1) {
            const line = file.lines[i];
            if (line.length > 2000) continue;
            const trimmed = line.trim();
            if (!trimmed || COMMENT_RE.test(trimmed)) continue;
            for (const rule of rules) {
              if (!rule.re.test(line)) continue;
              findings.push(at({ file, index: i, line }, { severity: rule.severity, title: rule.title, detail: rule.detail, fix: rule.fix }));
            }
          }
        }
        return outcome(findings);
      },
    },
    {
      id: 'electron-ipc-boundary',
      title: 'Electron preload and navigation expose only narrow safe APIs',
      category: 'Electron',
      level: 'medium',
      severity: 'high',
      kind: 'static',
      owasp: 'A08:2021 Software and Data Integrity Failures',
      cwe: 'CWE-269',
      why: 'Exposing ipcRenderer, shell or Node primitives to the page, or loading untrusted navigation/URLs, can give a renderer full control of the app.',
      fixTitle: 'Limit contextBridge APIs and validate navigation targets',
      run: async (ctx) => {
        if (!electronApp(ctx)) return na('Not applicable: no Electron app was detected.');
        const findings = [];
        const seen = new Set();
        const push = (item, data) => {
          const key = item.file.rel + ':' + item.index + ':' + data.title;
          if (seen.has(key)) return;
          seen.add(key);
          findings.push(at(item, data));
        };

        for (const file of ctx.corpus) {
          if (file.isTest || TOOL_PATH_RE.test(file.rel)) continue;
          for (let i = 0; i < file.lines.length; i += 1) {
            const line = file.lines[i];
            if (line.length > 2000) continue;
            const trimmed = line.trim();
            if (!trimmed || COMMENT_RE.test(trimmed)) continue;

            if (JS_SOURCE_RE.test(file.rel) && /\bexposeInMainWorld\s*\(/.test(line)) {
              const window = windowText(file, i, 0, 8);
              const rawBridge =
                /\bexposeInMainWorld\s*\([^,]+,\s*(?:ipcRenderer|require\s*\(|process|child_process|shell)\b/.test(window) ||
                /\b(?:ipcRenderer|process|child_process|shell)\b\s*[,}]/.test(window);
              if (rawBridge) {
                push(
                  { file, index: i, line },
                  {
                    severity: 'high',
                    title: 'Preload exposes raw Electron or Node primitives to the page',
                    detail: 'Giving the renderer ipcRenderer, require, process or shell lets any page script call main-process actions or run code. Narrow functions are fine; raw objects are not.',
                    fix: 'Expose named functions with contextBridge that check their arguments and call only a fixed set of ipcMain.handle channels.',
                  }
                );
              }
            }

            if (JS_SOURCE_RE.test(file.rel) && /\bshell\.openExternal\s*\(/.test(line)) {
              const window = windowText(file, i, 0, 2);
              if (/\$\{|['"`]\s*\+|\+\s*['"`]|req\.|request\.|args?\.|params?\.|input\./.test(window)) {
                push(
                  { file, index: i, line },
                  {
                    severity: 'high',
                    confidence: 'review',
                    title: 'Shell.openExternal uses a non-constant target',
                    detail: 'Caller-controlled text can open file:// or custom protocol URLs, which may launch local programs. If the value is checked nearby, this is safe.',
                    fix: 'Parse the URL, allow only https: and known hosts, and reject everything else before calling shell.openExternal.',
                  }
                );
              }
            }

            if (JS_SOURCE_RE.test(file.rel) && /\b(?:loadURL|executeJavaScript|executeJavaScriptInIsolatedWorld)\s*\(/.test(line)) {
              const method = /executeJavaScript/.test(line) ? 'executeJavaScript' : 'loadURL';
              const window = windowText(file, i, 0, 2);
              if (method === 'loadURL' && /\bhttp:\/\//.test(window) && !/localhost|127\.0\.0\.1/.test(window)) {
                push(
                  { file, index: i, line },
                  {
                    severity: 'medium',
                    confidence: 'review',
                    title: 'Electron window loads an insecure or remote HTTP URL',
                    detail: 'Remote or plain-HTTP pages extend the renderer attack surface. If this is a local-only page, ignore this.',
                    fix: 'Load local packaged files or an HTTPS origin with a strict Content-Security-Policy and no Node integration.',
                  }
                );
              } else if (/\$\{|['"`]\s*\+|\+\s*['"`]|req\.|args?\.|params?\.|url\s*\)?\s*$/.test(window)) {
                push(
                  { file, index: i, line },
                  {
                    severity: method === 'executeJavaScript' ? 'medium' : 'high',
                    confidence: 'review',
                    title: method === 'executeJavaScript' ? 'Electron executes non-constant JavaScript' : 'Electron loads a non-constant URL',
                    detail: 'If the value can be influenced by a page or remote response, this can execute code or navigate to an untrusted page.',
                    fix: method === 'executeJavaScript' ? 'Remove executeJavaScript or pass only constant code; use a narrow ipcMain handler instead.' : 'Allow only local file URLs or an explicit list of https origins before calling loadURL.',
                  }
                );
              }
            }

            if (JS_SOURCE_RE.test(file.rel) && /setWindowOpenHandler\s*\(/.test(line)) {
              const window = windowText(file, i, 0, 8);
              if (/action\s*:\s*['"]allow['"]/i.test(window) && !/action\s*:\s*['"]deny['"]/i.test(window)) {
                push(
                  { file, index: i, line },
                  {
                    severity: 'medium',
                    confidence: 'review',
                    title: 'Electron window-open handler allows new windows',
                    detail: 'Allowing arbitrary window.open targets can give pages a new window with different security preferences.',
                    fix: 'Return { action: "deny" } by default and open only an explicit allow-list of https URLs externally.',
                  }
                );
              }
            }

            if (HTML_SOURCE_RE.test(file.rel) && /<webview\b/i.test(line)) {
              push(
                { file, index: i, line },
                {
                  severity: 'high',
                  confidence: 'review',
                  title: 'Renderer markup uses a <webview> tag',
                  detail: 'A webview embed can bypass the normal renderer isolation and permission model.',
                  fix: 'Replace the webview with a separate BrowserWindow or WebContentsView with sandboxing and a narrow preload.',
                }
              );
            }
          }
        }
        return outcome(findings);
      },
    },
    {
      id: 'electron-renderer-csp',
      title: 'Electron renderer pages set a Content-Security-Policy',
      category: 'Electron',
      level: 'medium',
      severity: 'medium',
      kind: 'static',
      owasp: 'A05:2021 Security Misconfiguration',
      cwe: 'CWE-1021',
      why: 'Electron pages often have access to powerful bridges. A strict CSP reduces the chance that injected markup reaches those bridges.',
      fixTitle: 'Add a strict CSP to Electron renderer pages',
      run: async (ctx) => {
        if (!electronApp(ctx)) return na('Not applicable: no Electron app was detected.');
        const htmlFiles = ctx.corpus.filter((file) => !file.isTest && !TOOL_PATH_RE.test(file.rel) && /\.(?:html?|xhtml)$/i.test(file.rel));
        if (!htmlFiles.length) return na('Not applicable: no renderer HTML file was found in the project.');
        const codeHasCsp = ctx.corpus.some((file) => {
          if (file.isTest || TOOL_PATH_RE.test(file.rel)) return false;
          return file.lines.some((line) => line.length < 2000 && /content-security-policy/i.test(line) && /onHeadersReceived|webRequest|setHeader|session\./i.test(line));
        });
        const findings = [];
        for (const file of htmlFiles) {
          const text = file.lines.join('\n');
          const meta = /<meta\b[^>]*content-security-policy[^>]*>/i.exec(text);
          if (!meta) continue;
          const unsafe = /unsafe-inline|unsafe-eval/i.test(meta[0]);
          const wildcard = /script-src[^;]*\*/i.test(meta[0]);
          if (unsafe || wildcard) {
            findings.push(
              finding({
                severity: 'medium',
                confidence: 'review',
                title: 'Renderer CSP allows unsafe script sources',
                detail: 'A CSP containing unsafe-inline, unsafe-eval or a wildcard script source gives little protection against injected scripts.',
                file: file.rel,
                evidence: meta[0].slice(0, 180),
                fix: "Remove 'unsafe-inline' and 'unsafe-eval', use nonces or hashes, and set script-src 'self'.",
              })
            );
          }
        }
        if (findings.length) return outcome(findings);
        const hasMeta = htmlFiles.some((file) => /<meta\b[^>]*content-security-policy[^>]*>/i.test(file.lines.join('\n')));
        if (hasMeta || codeHasCsp) return outcome([]);
        return outcome([
          finding({
            severity: 'low',
            confidence: 'review',
            title: 'No Content-Security-Policy was found in the renderer HTML',
            detail: 'No CSP meta tag or session header was found. If the policy is injected by the main process in a way this scan cannot see, ignore this.',
            file: htmlFiles[0].rel,
            evidence: 'Checked ' + htmlFiles.length + ' HTML file' + (htmlFiles.length === 1 ? '' : 's') + ' for a CSP meta tag.',
            fix: 'Add a strict CSP meta tag to each renderer page or set Content-Security-Policy through session.webRequest.onHeadersReceived.',
          }),
        ]);
      },
    },
    {
      id: 'offline-cache-exposure',
      title: 'Offline caching keeps only public data on the device',
      category: 'Offline',
      level: 'medium',
      severity: 'medium',
      kind: 'static',
      owasp: 'A04:2021 Insecure Design',
      cwe: 'CWE-524',
      why: 'An offline app keeps copies of responses on disk. Caching authenticated API data leaves private information readable after logout or on a shared computer.',
      fixTitle: 'Keep authenticated API responses out of offline caches',
      run: async (ctx) => {
        const swFiles = hasServiceWorkerFiles(ctx);
        if (!offlineApp(ctx) && !swFiles) return na('Not applicable: no offline or service worker runtime was detected.');
        const findings = [];
        const seen = new Set();
        for (const file of ctx.corpus) {
          if (file.isTest || TOOL_PATH_RE.test(file.rel)) continue;
          const swLike = SW_FILE_RE.test(file.rel) || /workbox|serviceWorker|service-worker|caches\./.test(file.lines.join('\n'));
          if (!swLike) continue;
          for (let i = 0; i < file.lines.length; i += 1) {
            const line = file.lines[i];
            if (line.length > 2000) continue;
            const trimmed = line.trim();
            if (!trimmed || COMMENT_RE.test(trimmed)) continue;
            if (!/\b(?:caches\.open|cache\.addAll|cache\.put|cache\.add|runtimeCaching|NetworkFirst|CacheFirst|StaleWhileRevalidate)\b/.test(line)) continue;
            const window = windowText(file, i, 2, 6);
            if (!/(?:\/api\/|\/graphql\b|\/trpc\b|\/v\d+\/|authorization|bearer|private|user)/i.test(window)) continue;
            const key = file.rel + ':' + i;
            if (seen.has(key)) continue;
            seen.add(key);
            findings.push(
              at(
                { file, index: i, line },
                {
                  severity: /Authorization|Bearer|private|user/i.test(window) ? 'high' : 'medium',
                  confidence: 'review',
                  title: 'Service worker caches API or private responses',
                  detail: 'Cached API responses stay on the device and can be shown after logout or to another local user. If the data is public, ignore this.',
                  fix: 'Use network-only for authenticated API paths, or clear the API cache on logout and never cache responses that contain personal data.',
                }
              )
            );
          }
        }
        return outcome(findings);
      },
    },
  ];
}

module.exports = { createTests, _internals: { electronApp, offlineApp } };
