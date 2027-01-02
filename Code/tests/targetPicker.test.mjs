import test from 'node:test';
import assert from 'node:assert/strict';

import { tabOptions } from '../renderer/automationTool/targetPicker.js';

const tab = (id, accountName, patch = {}) => Object.assign({
  id,
  accountName,
  title: 'Chat ' + id,
  supported: true,
  busy: false,
  sleeping: false,
}, patch);

test('every tab is listed in tab-bar order, with repeats of an account numbered', () => {
  const options = tabOptions([tab('a', 'eric'), tab('b', 'other'), tab('c', 'eric')]);
  assert.deepEqual(options.map((item) => item.value), ['tab:a', 'tab:b', 'tab:c']);
  assert.deepEqual(options.map((item) => item.text), [
    '1. eric #1 \u00b7 Chat a',
    '2. other \u00b7 Chat b',
    '3. eric #2 \u00b7 Chat c',
  ]);
});

test('busy and unsupported tabs cannot be selected', () => {
  const options = tabOptions([tab('a', 'x', { busy: true }), tab('b', 'y', { supported: false })]);
  assert.deepEqual(options.map((item) => item.disabled), [true, true]);
});