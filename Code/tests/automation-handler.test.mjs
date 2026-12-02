import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createAutomationHandler } = require('../utils/automation-handler.js');
const fileSeeder = require('../utils/fileSeeder.js');

function harness(ticketPatch = {}, overrides = {}) {
  const ticket = Object.assign({
    id: 'tkt_test',
    repoPath: '',
    repoName: 'sample',
    title: 'Test work',
    prompt: 'Implement it',
    accountId: 'claude-1',
    state: 'llm_working',
    round: 1,
    progressReplyCount: 0,
    sentFiles: [],
    appliedFiles: [],
    failedFiles: [],
    historyId: null,
    reviewAcked: false,
    error: '',
    log: [],
    events: [],
    timeline: [],
  }, ticketPatch);
  const calls = [];
  const store = {
    get: () => ticket,
    update: (_id, patch) => Object.assign(ticket, patch),
    transition: (_id, from, to, note) => {
      if (ticket.state !== from) return false;
      ticket.events.push({ from, to, note });
      ticket.state = to;
      return true;
    },
    log: (_id, level, msg) => ticket.log.push({ level, msg }),
    addTimeline: (_id, event) => ticket.timeline.push(event),
  };
  const handler = createAutomationHandler(Object.assign({
    ticketStore: store,
    bridgeClient: { post: async (_route, body) => { calls.push(body); return { ok: true }; } },
    docignoreUtils: { getIgnoreRules: async () => [], isIgnored: () => false },
    fileOps: { getFolderTree: async () => [] },
    fileSeeder: {
      previewContent: async (_repo, entries) => ({
        details: entries.map((entry) => ({
          resolved: entry.relPath,
          ambiguous: false,
          warning: null,
          parseWarning: null,
          content: entry.content,
        })),
      }),
    },
    flowHistory: {
      applyWithHistory: async () => ({
        created: ['src/change.js'],
        overwritten: [],
        patched: [],
        errors: [],
        historyId: 'hist_1',
      }),
    },
    send: () => {},
  }, overrides));
  return { handler, ticket, calls };
}

test('helper sends only repository-echo-matched file requests', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-reply-files-'));
  try {
    fs.mkdirSync(path.join(dir, 'src'));
    fs.writeFileSync(path.join(dir, 'src', 'app.js'), 'export const ok = true;', 'utf8');
    const { handler, ticket, calls } = harness({ repoPath: dir, repoName: 'sample project' });
    await handler.handleEvent({
      ticketId: ticket.id,
      kind: 'reply',
      text: '```text\n^|send-file-contents|^\nrepo=sample%20project\nsrc/app.js\n```',
    });
    assert.equal(calls[0].mode, 'send_files');
    assert.equal(calls[0].files[0].content, 'export const ok = true;');
    assert.equal(ticket.sentFiles[0], 'src/app.js');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('mismatched repository echo fails without reading or sending files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-reply-mismatch-'));
  try {
    const { handler, ticket, calls } = harness({ repoPath: dir });
    await handler.handleEvent({
      ticketId: ticket.id,
      kind: 'reply',
      text: '```text\n^|send-file-contents|^\nrepo=other\nsrc/app.js\n```',
    });
    assert.equal(ticket.state, 'failed');
    assert.equal(ticket.error, 'repo_mismatch');
    assert.deepEqual(calls, [{ mode: 'stop' }]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Claude skill preamble with a provide-codebase marker is handled as a tree request', async () => {
  const { handler, ticket, calls } = harness();
  await handler.handleEvent({
    ticketId: ticket.id,
    kind: 'reply',
    text: 'Read the code-output-strict skill before replying to the HelperTool ticket\n'
      + 'text ^|provide-codebase|^',
  });
  assert.equal(ticket.state, 'sending_tree');
  assert.equal(calls[0].mode, 'send_tree');
});

test('a short Claude progress update keeps the ticket working and resumes browser polling', async () => {
  const { handler, ticket, calls } = harness();
  await handler.handleEvent({
    ticketId: ticket.id,
    kind: 'reply',
    text: 'Adding live timers and bot avatars to the ticket UI',
    round: 4,
  });
  assert.equal(ticket.state, 'llm_working');
  assert.equal(ticket.error, '');
  assert.equal(ticket.progressReplyCount, 1);
  assert.deepEqual(calls, [{ mode: 'continue_waiting' }]);
  assert.ok(ticket.timeline.some((event) => event.title === 'Claude is still working'));
});

test('unrecognized non-progress replies still fail rather than waiting forever', async () => {
  const { handler, ticket, calls } = harness();
  await handler.handleEvent({
    ticketId: ticket.id,
    kind: 'reply',
    text: 'This is an invalid response with no markers or file blocks.',
  });
  assert.equal(ticket.state, 'failed');
  assert.equal(ticket.error, 'unrecognized_reply');
  assert.deepEqual(calls, [{ mode: 'stop' }]);
});

test('code changes use history, request human review and stop the researcher job', async () => {
  const { handler, ticket, calls } = harness();
  await handler.handleEvent({
    ticketId: ticket.id,
    kind: 'reply',
    text: '^|output-results|^\n```text\nsrc/change.js\n<<<START\nconsole.log("done");\n<<<END\n```',
  });
  assert.equal(ticket.state, 'awaiting_human_review');
  assert.deepEqual(ticket.appliedFiles, ['src/change.js']);
  assert.equal(ticket.historyId, 'hist_1');
  assert.deepEqual(calls, [{ mode: 'stop' }]);
  assert.ok(ticket.timeline.some((event) => event.kind === 'reply' && event.text.includes('<<<START')));
});

test('automation applies full repo-relative paths without smart-anchor ambiguity', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-automation-explicit-path-'));
  try {
    const relPath = 'code/src/theme.css';
    fs.mkdirSync(path.dirname(path.join(dir, relPath)), { recursive: true });
    let appliedEntries = [];
    const { handler, ticket } = harness({ repoPath: dir }, {
      fileSeeder,
      flowHistory: {
        applyWithHistory: async (_repo, entries) => {
          appliedEntries = entries;
          return { created: [relPath], overwritten: [], patched: [], errors: [], historyId: 'hist_explicit' };
        },
      },
    });
    await handler.handleEvent({
      ticketId: ticket.id,
      kind: 'reply',
      text: '^|output-results|^\n```text\n' + relPath + '\n<<<START\n:root { --accent: #ff4d4d; }\n<<<END\n```',
    });
    assert.equal(ticket.state, 'awaiting_human_review');
    assert.equal(appliedEntries[0].resolved, relPath);
    assert.deepEqual(ticket.appliedFiles, [relPath]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('unapplied changes show the exact preview rejection reason', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-automation-preview-failure-'));
  try {
    const relPath = 'src/change.js';
    const { handler, ticket } = harness({ repoPath: dir }, {
      fileSeeder: {
        previewContent: async () => ({
          details: [{
            resolved: relPath,
            ambiguous: true,
            warning: null,
            parseWarning: null,
            content: 'console.log("done");',
          }],
        }),
      },
      flowHistory: { applyWithHistory: async () => { throw new Error('must not apply ambiguous paths'); } },
    });
    await handler.handleEvent({
      ticketId: ticket.id,
      kind: 'reply',
      text: '^|output-results|^\n```text\n' + relPath + '\n<<<START\nconsole.log("done");\n<<<END\n```',
    });
    assert.equal(ticket.state, 'failed');
    assert.match(ticket.error, /src\/change\.js: ambiguous_or_invalid_path/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('malformed output requests one corrected reply and then applies valid blocks', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-automation-output-retry-'));
  try {
    const relPath = 'code/src/theme.css';
    fs.mkdirSync(path.dirname(path.join(dir, relPath)), { recursive: true });
    const { handler, ticket, calls } = harness({ repoPath: dir }, {
      fileSeeder,
      flowHistory: {
        applyWithHistory: async () => ({
          created: [relPath],
          overwritten: [],
          patched: [],
          errors: [],
          historyId: 'hist_after_retry',
        }),
      },
    });
    await handler.handleEvent({
      ticketId: ticket.id,
      kind: 'reply',
      text: '^|output-results|^\n```text\n' + relPath + '\n<<<START\n:root {',
      round: 1,
    });
    assert.equal(ticket.state, 'llm_working');
    assert.equal(ticket.formatRetryCount, 1);
    assert.equal(calls[0].mode, 'send_retry');
    assert.match(calls[0].text, /complete file contents/);

    await handler.handleEvent({
      ticketId: ticket.id,
      kind: 'reply',
      text: '^|output-results|^\n```text\n' + relPath
        + '\n<<<START\n:root { --accent: #ff4d4d; }\n<<<END\n```',
      round: 2,
    });
    assert.equal(ticket.state, 'awaiting_human_review');
    assert.deepEqual(ticket.appliedFiles, [relPath]);
    assert.equal(calls[1].mode, 'stop');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('malformed output fails with a clear reason after the single retry is used', async () => {
  const { handler, ticket, calls } = harness();
  const reply = '^|output-results|^\nNo complete file blocks were included.';
  await handler.handleEvent({ ticketId: ticket.id, kind: 'reply', text: reply, round: 1 });
  assert.equal(calls[0].mode, 'send_retry');
  await handler.handleEvent({ ticketId: ticket.id, kind: 'reply', text: reply, round: 2 });
  assert.equal(ticket.state, 'failed');
  assert.match(ticket.error, /after one retry/);
  assert.equal(calls[1].mode, 'stop');
});

test('assistant completion markers wait for a human review acknowledgement', async () => {
  for (const marker of ['human-review-needed', 'done-ready-review']) {
    const { handler, ticket, calls } = harness();
    await handler.handleEvent({
      ticketId: ticket.id,
      kind: 'reply',
      text: '^|' + marker + '|^\nPlease check the result.',
    });
    assert.equal(ticket.state, 'awaiting_human_review');
    assert.equal(ticket.reviewAcked, false);
    assert.deepEqual(calls, [{ mode: 'stop' }]);
  }
});
