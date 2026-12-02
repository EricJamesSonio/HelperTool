'use strict';
const bridgeToken = require('./bridge-token');

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_RETRIES = 3;
const RETRY_DELAY_MS = 250;

function createClient(opts = {}) {
  const getPort = opts.getPort || (() => bridgeToken.getPort('researcher'));
  const getToken = opts.getToken || (() => bridgeToken.getToken());
  const fetchImpl = opts.fetch || globalThis.fetch;
  const timeoutMs = Number.isFinite(opts.timeoutMs) ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;
  const retries = Number.isInteger(opts.retries) ? opts.retries : DEFAULT_RETRIES;
  const retryDelayMs = Number.isFinite(opts.retryDelayMs) ? opts.retryDelayMs : RETRY_DELAY_MS;
  const sleep = opts.sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));

  function isApplicationError(data) {
    if (!data || typeof data.error !== 'string') return false;
    try {
      const nested = JSON.parse(data.error);
      return !!nested && typeof nested.reason === 'string';
    } catch {
      return false;
    }
  }

  async function request(method, pathname, body) {
    let lastError = new Error('researcher tool is not reachable');
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (attempt) await sleep(retryDelayMs * attempt);
      const port = getPort();
      if (!port) {
        lastError = new Error('researcher tool is not reachable');
        continue;
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const init = {
          method,
          headers: {
            'content-type': 'application/json',
            'x-local-token': getToken(),
          },
          signal: controller.signal,
        };
        if (body !== undefined) init.body = JSON.stringify(body);
        const res = await fetchImpl('http://127.0.0.1:' + port + pathname, init);
        const text = await res.text();
        let data = null;
        if (text) {
          try { data = JSON.parse(text); } catch { data = { raw: text }; }
        }
        if (!res.ok) {
          const error = new Error(method + ' ' + pathname + ' -> ' + res.status);
          error.status = res.status;
          error.body = data;
          error.retryable = res.status === 408 || res.status === 425 || res.status === 429
            || (res.status >= 500 && !isApplicationError(data));
          if (!error.retryable) {
            throw error;
          }
          lastError = error;
          continue;
        }
        return data === null ? {} : data;
      } catch (err) {
        if (err && err.retryable === false) {
          throw err;
        }
        lastError = controller.signal.aborted
          ? new Error(method + ' ' + pathname + ' timed out')
          : err;
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastError;
  }

  return {
    request,
    get: (pathname) => request('GET', pathname),
    post: (pathname, body) => request('POST', pathname, body === undefined ? {} : body),
  };
}

module.exports = Object.assign({ createClient }, createClient());
