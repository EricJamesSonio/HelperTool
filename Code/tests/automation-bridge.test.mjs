import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { processAutomationText, processText } from '../renderer/flowTool/processor.mjs';

const require = createRequire(import.meta.url);
const ticketStore = require('../utils/ticketStore.js');
const fileSeeder = require('../utils/fileSeeder.js');
const bridgeClient = require('../utils/bridgeClient.js');
const { buildAutomationPrompt } = require('../utils/automationPrompt.js');

test('processor classifies bridge protocol and parses code entries', () => {
  assert.equal(processText('', '^|provide-codebase|^').kind, 'codebase_request');
  assert.deepEqual(
    processText('', '^|send-file-contents|^\n```text\nsrc/main.js\n```').paths,
    ['src/main.js']
  );
  const output = processText('', '^|output-results|^\n```text\nsrc/main.js\n<<<START\nconsole.log(1);\n<<<END\n```');
  assert.equal(output.kind, 'file_changes');
  assert.equal(output.review.entries.length, 1);
  assert.equal(output.review.entries[0].relPath, 'src/main.js');
});

test('output-results parsing accepts prose around complete file blocks', () => {
  const reply = '^|output-results|^\nExplanation before the code.\n'
    + 'text\nCopy\nDownload\ncode/src/renderer/styles/theme.css\n<<<START\n'
    + ':root { --accent: #ff4d4d; }\n<<<END\n^|done-ready-review|^\n';
  const output = processAutomationText('', reply);
  assert.equal(output.kind, 'file_changes');
  assert.equal(output.review.entries.length, 1);
  assert.equal(output.review.entries[0].relPath, 'code/src/renderer/styles/theme.css');
});

test('automation code blocks reuse Flow Tool surgical path parsing', () => {
  const output = processAutomationText('', '^|output-results|^\n```text\n'
    + 'Code/renderer/automationTool/ui.js (Add after: imports)\n<<<START\nimport { openFlowTool } from "./flow.js";\n<<<END\n'
    + 'Code/renderer/automationTool/ui.js (Replace: renderStepPanel)\n<<<START\nfunction renderStepPanel() {}\n<<<END\n```');
  assert.equal(output.kind, 'file_changes');
  assert.deepEqual(output.review.entries.map((entry) => ({
    relPath: entry.relPath,
    mode: entry.mode,
    target: entry.target,
  })), [
    { relPath: 'Code/renderer/automationTool/ui.js', mode: 'addAfter', target: 'imports' },
    { relPath: 'Code/renderer/automationTool/ui.js', mode: 'update', target: 'renderStepPanel' },
  ]);
});

test('bridge retries transient failures with the same idempotency payload', async () => {
  const requests = [];
  const client = bridgeClient.createClient({
    getPort: () => 5123,
    getToken: () => 'token',
    sleep: async () => {},
    retries: 2,
    fetch: async (url, init) => {
      requests.push({ url, body: init.body });
      if (requests.length === 1) return { ok: false, status: 503, text: async () => '{"error":"busy"}' };
      return { ok: true, status: 200, text: async () => '{"ok":true}' };
    },
  });
  const body = { commandId: 'command-once', mode: 'send_followup', text: 'polish' };
  assert.deepEqual(await client.post('/jobs/ticket/next', body), { ok: true });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].body, requests[1].body);
});

test('bridge does not retry permanent client errors', async () => {
  let requests = 0;
  const client = bridgeClient.createClient({
    getPort: () => 5123,
    getToken: () => 'token',
    sleep: async () => {},
    fetch: async () => {
      requests += 1;
      return { ok: false, status: 409, text: async () => '{"ok":false,"reason":"job_closed"}' };
    },
  });
  await assert.rejects(() => client.post('/jobs/ticket/next', { mode: 'send_followup' }), (err) => {
    assert.equal(err.status, 409);
    assert.equal(err.body.reason, 'job_closed');
    return true;
  });
  assert.equal(requests, 1);

  let applicationRequests = 0;
  const legacyServer = bridgeClient.createClient({
    getPort: () => 5123,
    getToken: () => 'token',
    sleep: async () => {},
    fetch: async () => {
      applicationRequests += 1;
      return {
        ok: false,
        status: 500,
        text: async () => '{"error":"{\\"ok\\":false,\\"reason\\":\\"job_closed\\"}"}',
      };
    },
  });
  await assert.rejects(() => legacyServer.post('/jobs/ticket/next', { mode: 'send_followup' }));
  assert.equal(applicationRequests, 1);
});

test('bridge retries a not_waiting reply on the next-command route', async () => {
  let requests = 0;
  const client = bridgeClient.createClient({
    getPort: () => 5123,
    getToken: () => 'token',
    sleep: async () => {},
    retries: 3,
    fetch: async () => {
      requests += 1;
      return { ok: false, status: 409, text: async () => '{"ok":false,"reason":"not_waiting"}' };
    },
  });
  await assert.rejects(() => client.post('/jobs/ticket/next', { mode: 'send_followup' }), (err) => {
    assert.equal(err.status, 409);
    assert.equal(err.body.reason, 'not_waiting');
    return true;
  });
  assert.equal(requests, 4);
});

test('output-results parsing reports a truncated file block', () => {
  const output = processAutomationText('', '^|output-results|^\n```text\nsrc/theme.css\n<<<START\n:root {');
  assert.equal(output.kind, 'file_changes');
  assert.equal(output.review.entries.length, 0);
  assert.match(output.review.error, /src\/theme\.css.*missing <<<END/);
});

test('an explicit repo-relative path bypasses ambiguous smart anchoring', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-explicit-preview-'));
  try {
    const relPath = 'code/src/renderer/styles/theme.css';
    fs.mkdirSync(path.dirname(path.join(dir, relPath)), { recursive: true });
    const preview = await fileSeeder.previewContent(dir, [{
      relPath,
      resolved: relPath,
      mode: 'full',
      content: ':root { --accent: #ff4d4d; }\n',
    }]);
    assert.equal(preview.details[0].resolved, relPath);
    assert.equal(preview.details[0].ambiguous, false);
    assert.equal(preview.details[0].warning, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('automation parser recognizes a marker after a short Claude skill preamble', () => {
  const reply = 'Read the code-output-strict skill before replying to the HelperTool ticket\n'
    + 'text ^|provide-codebase|^';
  assert.equal(processText('', reply).kind, 'unknown');
  assert.equal(processAutomationText('', reply).kind, 'codebase_request');
});

test('automation prompt includes HelperTool context, repository scope and response protocol', async () => {
  const claudePrompt = await buildAutomationPrompt({
    id: 'tkt_prompt',
    repoName: 'sample project',
    repoPath: 'C:\\work\\sample project',
    prompt: 'Add a feature.',
    serviceId: 'claude',
  });
  assert.equal(claudePrompt.startsWith('/code-output-strict'), false);
  assert.match(claudePrompt, /Apply the Claude skill `\/code-output-strict`/);
  assert.match(claudePrompt, /Repository root path: C:\\work\\sample project/);
  assert.match(claudePrompt, /repo=sample%20project/);
  assert.match(claudePrompt, /USER TASK\nAdd a feature\./);

  const deepseekPrompt = await buildAutomationPrompt({
    id: 'tkt_deepseek',
    repoName: 'sample',
    repoPath: 'C:\\work\\sample',
    prompt: 'Add a feature.',
    serviceId: 'deepseek',
  });
  assert.equal(deepseekPrompt.startsWith('/code-output-strict'), false);
  assert.match(deepseekPrompt, /You are the coding agent working through HelperTool/);
  assert.match(deepseekPrompt, /surgical targets must be named AST nodes/);
  assert.match(deepseekPrompt, /Repository root path: C:\\work\\sample/);
  assert.match(deepseekPrompt, /TICKET WORKFLOW PROTOCOL/);
  assert.ok(deepseekPrompt.includes('^|output-results|^'));
});

test('ticket store persists, transitions and filters tickets', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-ticket-store-'));
  try {
    fs.writeFileSync(path.join(dir, 'automation-tickets.json'), JSON.stringify({
      tickets: [{
        id: 'legacy-review',
        state: 'awaiting_next',
        createdAt: 1,
        updatedAt: 2,
        events: [
          { at: 1, from: 'applying', to: 'awaiting_human_review' },
          { at: 2, from: 'awaiting_human_review', to: 'awaiting_next' },
        ],
      }],
    }));
    ticketStore.init({ getPath: () => dir });
    assert.equal(ticketStore.get('legacy-review').state, 'awaiting_human_review');
    const created = ticketStore.create({
      repoPath: path.join(dir, 'repo'),
      prompt: 'Implement a feature',
      accountId: 'claude-1',
    });
    assert.equal(created.state, 'draft');
    assert.equal(ticketStore.transition(created.id, 'draft', 'queued', 'sent'), true);
    assert.equal(ticketStore.transition(created.id, 'draft', 'failed', 'stale'), false);
    assert.equal(ticketStore.list({ state: 'queued' }).length, 1);
    assert.equal(ticketStore.recordProcessedEvent(created.id, 'job-1:event-1'), true);
    assert.equal(ticketStore.recordProcessedEvent(created.id, 'job-1:event-1'), false);
    assert.deepEqual(ticketStore.get(created.id).processedEventIds, ['job-1:event-1']);
    assert.ok(created.timeline.some((event) => event.kind === 'task' && event.text === 'Implement a feature'));
    assert.ok(ticketStore.get(created.id).timeline.some((event) => event.kind === 'state' && event.to === 'queued'));
    const persisted = JSON.parse(fs.readFileSync(path.join(dir, 'automation-tickets.json'), 'utf8'))
      .tickets.find((ticket) => ticket.id === created.id);
    assert.equal(persisted.state, 'queued');
    assert.deepEqual(persisted.processedEventIds, ['job-1:event-1']);
    assert.equal(ticketStore.remove(created.id), true);
    assert.equal(ticketStore.get(created.id), null);
    const remaining = JSON.parse(fs.readFileSync(path.join(dir, 'automation-tickets.json'), 'utf8')).tickets;
    assert.equal(remaining.length, 1);
    assert.equal(remaining[0].id, 'legacy-review');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});