'use strict';
const bridgeToken = require('./bridge-token');

const DEFAULT_TIMEOUT_MS = 5000;

async function request(method, pathname, body) {
  const port = bridgeToken.getPort('researcher');
  if (!port) throw new Error('researcher tool is not reachable');
  const base = 'http://127.0.0.1:' + port;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  try {
    const init = {
      method,
      headers: { 'content-type': 'application/json' },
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
  } finally {
    clearTimeout(timer);
  }
}

module.exports = {
  get: (pathname) => request('GET', pathname),
  post: (pathname, body) => request('POST', pathname, body === undefined ? {} : body),
};