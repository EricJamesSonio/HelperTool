'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bridgeToken = require('./bridge-token');

const VERSION = '0.2.0';
const MAX_BODY = 64 * 1024 * 1024;

function json(res, code, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(code, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  });
  res.end(body);
}

function describeError(err) {
  const message = err && err.message ? err.message : 'server_error';
  if (message === 'invalid_event' || message === 'reply_text_required'
    || message === 'invalid_event_id' || message === 'invalid_json') {
    return { status: 400, reason: message, retryable: false };
  }
  if (message === 'body_too_large') return { status: 413, reason: message, retryable: false };
  if (message === 'ticket_not_found') return { status: 404, reason: message, retryable: false };
  return { status: 500, reason: message, retryable: true };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('body_too_large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(new Error('invalid_json'));
      }
    });
    req.on('error', reject);
  });
}

function tokenMatches(given, expected) {
  if (typeof given !== 'string' || !expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function createFlowServer(ctx) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');

      if (req.method === 'GET' && url.pathname === '/health') {
        return json(res, 200, { ok: true, version: VERSION, bridge: 'helper/v1', passive: 'v1' });
      }

      if (req.method === 'GET' && url.pathname === '/repos') {
        return json(res, 200, typeof ctx.getRepos === 'function' ? ctx.getRepos() : []);
      }

      if (!tokenMatches(req.headers['x-local-token'], bridgeToken.getToken())) {
        return json(res, 401, { ok: false, reason: 'unauthorized', retryable: false, error: 'unauthorized' });
      }

      if (req.method === 'GET' && url.pathname === '/passive/status') {
        const passive = require('./passiveMode');
        return json(res, 200, Object.assign({ ok: true }, passive.getStatus()));
      }

      if (req.method === 'POST' && url.pathname === '/passive/reply') {
        const body = await readBody(req);
        const passive = require('./passiveMode');
        return json(res, 200, await passive.handleReply(body));
      }

      if (req.method === 'POST' && url.pathname === '/event') {
        const body = await readBody(req);
        if (typeof ctx.handleEvent !== 'function') {
          return json(res, 503, {
            ok: false, reason: 'handler_unavailable', retryable: true, error: 'handler_unavailable',
          });
        }
        const result = await ctx.handleEvent(body);
        const accepted = body && Number.isFinite(body.seq) ? { seq: body.seq } : {};
        return json(res, 200, Object.assign({ ok: true }, result || {}, accepted));
      }

      if (req.method === 'POST' && url.pathname === '/read-files') {
        const body = await readBody(req);
        const { repoPath, paths } = body;
        const root = path.resolve(repoPath);
        const reads = await Promise.all((Array.isArray(paths) ? paths : []).map(async (p) => {
          try {
            const abs = path.resolve(root, p);
            if (abs === root || !abs.startsWith(root + path.sep)) return null;
            const content = await fs.promises.readFile(abs, 'utf8');
            return { path: p, content };
          } catch (err) {
            console.error('[flowServer] failed to read', p, err.message);
            return null;
          }
        }));
        return json(res, 200, { files: reads.filter(Boolean) });
      }

      return json(res, 404, { ok: false, reason: 'not_found', retryable: false, error: 'not_found' });
    } catch (err) {
      const described = describeError(err);
      return json(res, described.status, {
        ok: false,
        reason: described.reason,
        retryable: described.retryable,
        error: described.reason,
      });
    }
  });

  return {
    listen: (port) => new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        const actualPort = server.address().port;
        bridgeToken.publish({ role: 'helper', port: actualPort });
        resolve(actualPort);
      });
    }),
    close: () => new Promise((resolve, reject) => {
      bridgeToken.unpublish('helper');
      if (!server.listening) return resolve();
      server.close((err) => err ? reject(err) : resolve());
    }),
  };
}

module.exports = { createFlowServer };