'use strict';
const bridgeToken = require('./bridge-token');

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_RETRIES = 1;
const RETRY_DELAY_MS = 250;

async function request(method, pathname, body) {
  const port = bridgeToken.getPort('researcher');
  if (!port) throw new Error('researcher tool is not reachable');
  const base = 'http://127.0.0.1:' + port;

  let lastError;
  for (let attempt = 0; attempt <= DEFAULT_RETRIES; attempt += 1) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * attempt));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
    try {
      const init = {
        method,
        headers: {
          'content-type': 'application/json',
          'x-local-token': bridgeToken.getToken(),
        },
        signal: controller.signal,
      };
      if (body !== undefined) init.body = JSON.stringify(body);
      const res = await fetch(base + pathname, init);
      const text = await res.text();
      let data = null;
      if (text) {
        try { data = JSON.parse(text); } catch { data = { raw: text }; }
      }
      if (!res.ok) throw new Error(method + ' ' + pathname + ' -> ' + res.status);
      return data === null ? {} : data;
    } catch (err) {
      lastError = controller.signal.aborted
        ? new Error(method + ' ' + pathname + ' timed out')
        : err;
      if (err && Number.isInteger(err.status) && err.status < 500) throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

module.exports = {
  get: (pathname) => request('GET', pathname),
  post: (pathname, body) => request('POST', pathname, body === undefined ? {} : body),
};