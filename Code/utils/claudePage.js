'use strict';

const SELECTORS = {
  composer: 'div[contenteditable="true"].ProseMirror',
  send: 'button[aria-label="Send message" i]',
  stop: 'button[aria-label="Stop response" i]',
  message: '[data-is-streaming]',
  body: '.font-claude-response, .font-claude-message',
};

const COMPOSER_TIMEOUT_MS = 45000;
const REPLY_TIMEOUT_MS = 15 * 60 * 1000;
const POLL_MS = 1000;
const STABLE_POLLS = 4;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function run(wc, fn, arg) {
  if (!wc || wc.isDestroyed()) throw new Error('tab_missing');
  return wc.executeJavaScript('(' + fn.toString() + ')(' + JSON.stringify(arg) + ')', true);
}

function pageSnapshot(sel) {
  function serialize(node) {
    if (node.nodeType === 3) return node.textContent;
    if (node.nodeType !== 1 || node.tagName === 'BUTTON') return '';
    const fence = String.fromCharCode(96, 96, 96);
    if (node.tagName === 'PRE') {
      const code = node.querySelector('code') || node;
      return '\n' + fence + '\n' + code.textContent.replace(/\n+$/, '') + '\n' + fence + '\n';
    }
    const blocks = node.querySelectorAll('pre');
    if (!blocks.length) return node.innerText + '\n';
    if (blocks.length === 1) {
      const extra = node.textContent.replace(blocks[0].textContent, '');
      if (extra.length < 40 && extra.indexOf('^|') < 0) return serialize(blocks[0]);
    }
    return Array.from(node.childNodes).map(serialize).join('');
  }

  const messages = document.querySelectorAll(sel.message);
  const last = messages[messages.length - 1];
  const body = last ? last.querySelector(sel.body) || last : null;
  const composer = document.querySelector(sel.composer);
  return {
    count: messages.length,
    text: body ? serialize(body).trim() : '',
    busy: !!document.querySelector(sel.stop) || (!!last && last.getAttribute('data-is-streaming') === 'true'),
    ready: !!composer,
    draft: !!composer && !!composer.innerText.trim(),
    loggedOut: location.pathname.indexOf('/login') === 0,
  };
}

function pagePaste(arg) {
  const box = document.querySelector(arg.sel.composer);
  if (!box) return false;
  box.focus();
  const data = new DataTransfer();
  data.setData('text/plain', arg.text);
  box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  return true;
}

function pageClickSend(sel) {
  const button = document.querySelector(sel.send);
  if (!button || button.disabled) return false;
  button.click();
  return true;
}

function snapshot(wc) {
  return run(wc, pageSnapshot, SELECTORS);
}

async function waitForComposer(wc) {
  const end = Date.now() + COMPOSER_TIMEOUT_MS;
  while (Date.now() < end) {
    let page = null;
    try {
      page = await snapshot(wc);
    } catch (err) {
      if (err.message === 'tab_missing') throw err;
    }
    if (page && page.loggedOut) throw new Error('not_logged_in');
    if (page && page.ready && !wc.isLoading()) return;
    await delay(POLL_MS);
  }
  throw new Error('prompt_failed: no_input');
}

async function send(wc, text) {
  const pasted = await run(wc, pagePaste, { sel: SELECTORS, text });
  if (!pasted) throw new Error('prompt_failed: no_input');
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await delay(500);
    if (await run(wc, pageClickSend, SELECTORS)) return;
  }
  throw new Error('prompt_failed: send_not_ready');
}

async function waitForReply(wc, previousText, isStopped) {
  const end = Date.now() + REPLY_TIMEOUT_MS;
  let last = '';
  let stable = 0;
  while (Date.now() < end) {
    await delay(POLL_MS);
    if (isStopped()) return null;
    const page = await snapshot(wc);
    if (page.loggedOut) throw new Error('not_logged_in');
    if (page.busy || !page.text || page.text === previousText) {
      stable = 0;
      continue;
    }
    stable = page.text === last ? stable + 1 : 0;
    last = page.text;
    if (stable >= STABLE_POLLS) return page.text;
  }
  throw new Error('reply_timeout');
}

module.exports = { snapshot, waitForComposer, send, waitForReply };