import assert from 'node:assert/strict';
import test from 'node:test';
import { transform } from 'esbuild';
import { readFile } from 'node:fs/promises';

const flowSource = await readFile(new URL('../renderer/automationTool/flow.js', import.meta.url), 'utf8');
const flowModule = { exports: {} };
const { code } = await transform(flowSource, { format: 'cjs' });
new Function('module', 'exports', code)(flowModule, flowModule.exports);
const { categoryOf, computeSteps, ticketTimeline } = flowModule.exports;

test('unknown ticket states fail at the most recent known step instead of breaking rendering', () => {
  const result = computeSteps({
    state: 'prompt_failed',
    createdAt: 100,
    events: [{ at: 110, from: 'draft', to: 'prompting' }],
  });

  assert.equal(result.current, 2);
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
