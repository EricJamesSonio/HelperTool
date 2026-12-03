import assert from 'node:assert/strict';
import test from 'node:test';
import { transform } from 'esbuild';
import { readFile } from 'node:fs/promises';

const flowSource = await readFile(new URL('../renderer/automationTool/flow.js', import.meta.url), 'utf8');
const flowModule = { exports: {} };
const { code } = await transform(flowSource, { format: 'cjs' });
new Function('module', 'exports', code)(flowModule, flowModule.exports);
const { categoryOf, computeSteps, entriesForStep, ticketTimeline } = flowModule.exports;

test('unknown ticket states fail at the most recent known step instead of breaking rendering', () => {
  const result = computeSteps({
    state: 'prompt_failed',
    createdAt: 100,
    events: [{ at: 110, from: 'draft', to: 'prompting' }],
  });

  assert.equal(result.steps[result.current].def.key, 'prompt');
  assert.equal(result.ended, true);
  assert.equal(result.steps[result.current].status, 'failed');
  assert.equal(categoryOf('prompt_failed'), 'failed');
});

test('malformed event and log collections are treated as empty history', () => {
  const ticket = {
    state: 'llm_working',
    createdAt: 100,
    events: { at: 110, to: 'prompting' },
    log: 'invalid',
  };

  assert.doesNotThrow(() => computeSteps(ticket));
  assert.deepEqual(ticketTimeline(ticket), []);
});

test('a follow-up keeps previous step visits complete and their timeline entries available', () => {
  const ticket = {
    state: 'llm_working',
    round: 2,
    createdAt: 100,
    events: [
      { at: 110, from: 'draft', to: 'queued' },
      { at: 120, from: 'queued', to: 'waking' },
      { at: 130, from: 'waking', to: 'prompting' },
      { at: 140, from: 'prompting', to: 'llm_working' },
      { at: 150, from: 'llm_working', to: 'awaiting_human_review' },
      { at: 170, from: 'awaiting_human_review', to: 'prompting' },
      { at: 180, from: 'prompting', to: 'llm_working' },
    ],
    timeline: [
      { at: 160, kind: 'reply', title: 'First review reply', text: 'First round changes.' },
      { at: 175, kind: 'task', title: 'Human-review follow-up', text: 'Polish the changes.' },
    ],
  };

  const { steps } = computeSteps(ticket);
  const review = steps.find((step) => step.def.key === 'review');
  assert.equal(review.status, 'done');
  assert.equal(review.visits, 1);
  const history = ticketTimeline(ticket);
  assert.ok(entriesForStep(history, review).some((entry) => entry.title === 'First review reply'));
  assert.ok(history.some((entry) => entry.title === 'Human-review follow-up'));
});

test('progress steps follow repeated AI file-request and context-send cycles', () => {
  const states = [
    ['draft', 'queued'],
    ['queued', 'waking'],
    ['waking', 'ready'],
    ['ready', 'uploading_images'],
    ['uploading_images', 'prompting'],
    ['prompting', 'llm_working'],
    ['llm_working', 'reading_files'],
    ['reading_files', 'sending_files'],
    ['sending_files', 'llm_working'],
    ['llm_working', 'reading_files'],
    ['reading_files', 'sending_tree'],
    ['sending_tree', 'llm_working'],
    ['llm_working', 'applying'],
    ['applying', 'awaiting_human_review'],
  ];
  const result = computeSteps({
    state: 'awaiting_human_review',
    createdAt: 100,
    events: states.map(([from, to], index) => ({ at: 110 + index * 10, from, to })),
  });

  assert.deepEqual(result.steps.map((step) => step.def.key), [
    'queued', 'wake', 'images', 'prompt', 'ai', 'read', 'send', 'ai',
    'read', 'send', 'ai', 'apply', 'review',
  ]);
  assert.equal(result.steps.filter((step) => step.def.key === 'ai').length, 3);
  assert.equal(result.steps.filter((step) => step.def.key === 'read').length, 2);
  assert.equal(result.steps[result.current].status, 'waiting');
});

test('Researcher awaiting_next keeps the latest meaningful Helper step active', () => {
  const result = computeSteps({
    state: 'awaiting_next',
    createdAt: 100,
    events: [
      { at: 110, from: 'applying', to: 'awaiting_human_review' },
      { at: 120, from: 'awaiting_human_review', to: 'awaiting_next' },
    ],
  });

  assert.equal(result.ended, false);
  assert.equal(result.steps[result.current].def.key, 'review');
  assert.equal(result.steps[result.current].status, 'waiting');
  assert.equal(categoryOf('awaiting_next'), 'active');
});
