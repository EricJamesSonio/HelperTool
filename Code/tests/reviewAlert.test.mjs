import test from 'node:test';
import assert from 'node:assert/strict';

import { createReviewTracker } from '../renderer/automationTool/reviewAlert.js';

const review = (at, patch = {}) => Object.assign({
  id: 't1',
  state: 'awaiting_human_review',
  reviewAcked: false,
  events: [{ at, from: 'applying', to: 'awaiting_human_review' }],
}, patch);

test('each review round alerts exactly once', () => {
  const isNew = createReviewTracker();
  assert.equal(isNew(review(1)), true);
  assert.equal(isNew(review(1)), false);
  assert.equal(isNew(review(2)), true);
});

test('other states and acknowledged reviews do not alert', () => {
  const isNew = createReviewTracker();
  assert.equal(isNew(review(1, { state: 'llm_working' })), false);
  assert.equal(isNew(review(1, { reviewAcked: true })), false);
  assert.equal(isNew(null), false);
});