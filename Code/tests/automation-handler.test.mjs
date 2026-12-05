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
    processedEventIds: [],
  }, ticketPatch);
  const calls = [];
  const requests = [];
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
    recordProcessedEvent: (_id, eventId) => {
      if (ticket.processedEventIds.includes(eventId)) return false;
      ticket.processedEventIds.push(eventId);
      return true;
    },
  };
  const handler = createAutomationHandler(Object.assign({
    ticketStore: store,
    bridgeClient: {
      post: async (route, body) => {
        requests.push({ route, body });
        if (route.endsWith('/resume')) {
          return { ok: true, job: { state: 'awaiting_next', awaitingHumanReview: true } };
        }
        calls.push(body);
        return { ok: true };
      },
    },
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
  return { handler, ticket, calls, requests };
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
    assert.equal(calls[0].mode, 'stop');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an empty file request gets one correction attempt instead of failing immediately', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-empty-file-request-'));
  try {
    const { handler, ticket, calls } = harness({ repoPath: dir, repoName: 'HelperTool' });
    await handler.handleEvent({
      ticketId: ticket.id,
      kind: 'reply',
      text: '```text\n^|send-file-contents|^\nrepo=HelperTool\n```',
    });
    assert.equal(ticket.state, 'prompting');
    assert.equal(ticket.error, '');
    assert.equal(ticket.fileRequestRetryCount, 1);
    assert.equal(calls[0].mode, 'send_retry');
    assert.match(calls[0].text, /No repo-relative file paths were included/);
    assert.match(calls[0].text, /repo=HelperTool/);
    assert.ok(ticket.timeline.some((event) => event.title === 'Requested files unavailable'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('unreadable requested paths are included in the correction sent to the AI', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-missing-file-request-'));
  try {
    const { handler, ticket, calls } = harness({ repoPath: dir, repoName: 'HelperTool' });
    await handler.handleEvent({
      ticketId: ticket.id,
      kind: 'reply',
      text: '```text\n^|send-file-contents|^\nrepo=HelperTool\nsrc/missing.js\n```',
    });
    assert.equal(ticket.state, 'prompting');
    assert.match(calls[0].text, /src\/missing\.js \(not_found\)/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('repeated empty file requests fail with a useful diagnostic and stop the job', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-empty-file-retry-'));
  try {
    const { handler, ticket, calls } = harness({
      repoPath: dir,
      repoName: 'HelperTool',
      fileRequestRetryCount: 1,
    });
    await handler.handleEvent({
      ticketId: ticket.id,
      kind: 'reply',
      text: '```text\n^|send-file-contents|^\nrepo=HelperTool\n```',
    });
    assert.equal(ticket.state, 'failed');
    assert.match(ticket.error, /^no_readable_files: No repo-relative file paths/);
    assert.equal(calls[0].mode, 'stop');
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
  assert.equal(calls[0].mode, 'continue_waiting');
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
  assert.equal(calls[0].mode, 'stop');
});

test('image-only clarification resends the task once without re-uploading its image', async () => {
  const { handler, ticket, calls } = harness({
    serviceId: 'claude',
    images: [{ name: 'screenshot.png', mimeType: 'image/png', size: 1234 }],
    prompt: 'Update the ticket card layout based on this screenshot.',
  });
  await handler.handleEvent({
    ticketId: ticket.id,
    kind: 'reply',
    text: "I can see the screenshot, but there's no message with it, so I'm not sure what you'd like to know.",
    round: 1,
  });

  assert.equal(ticket.state, 'prompting');
  assert.equal(ticket.imagePromptRecoveryCount, 1);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].mode, 'send_retry');
  assert.match(calls[0].text, /Update the ticket card layout based on this screenshot\./);
  assert.match(calls[0].text, /image is already attached earlier in this conversation/i);
  assert.doesNotMatch(calls[0].text, /Attached image\(s\) sent with this message: screenshot\.png/);
  assert.ok(ticket.timeline.some((event) => event.title === 'Resending task text without re-uploading the image'));
});

test('image-only clarification recovery is bounded to one resend', async () => {
  const { handler, ticket, calls } = harness({
    images: [{ name: 'screenshot.png', mimeType: 'image/png', size: 1234 }],
    imagePromptRecoveryCount: 1,
  });
  await handler.handleEvent({
    ticketId: ticket.id,
    kind: 'reply',
    text: "I can see the screenshot, but there's no message with it, so I'm not sure what you'd like to know.",
    round: 2,
  });

  assert.equal(ticket.state, 'failed');
  assert.equal(ticket.error, 'unrecognized_reply');
  assert.equal(calls[0].mode, 'stop');
});

test('manual prompt retry reuses the failed ticket chat without reattaching images', async () => {
  const { handler, ticket, requests } = harness({
    state: 'failed',
    error: 'prompt_failed: prompt_text_not_in_composer',
    serviceId: 'claude',
    conversationUrl: 'https://claude.ai/chat/chat-123',
    images: [{ name: 'screen.png', mimeType: 'image/png', size: 12 }],
    prompt: 'Update the floating chat head based on the screenshot.',
  });

  const result = await handler.retryPrompt(ticket.id);

  assert.equal(result.ok, true);
  assert.equal(ticket.state, 'prompting');
  assert.equal(ticket.error, '');
  assert.equal(requests[0].route, '/jobs/tkt_test/retry-prompt');
  assert.equal(requests[0].body.conversationUrl, 'https://claude.ai/chat/chat-123');
  assert.match(requests[0].body.prompt, /Update the floating chat head based on the screenshot\./);
  assert.match(requests[0].body.prompt, /Do not start a new chat or upload images again/);
  assert.doesNotMatch(requests[0].body.prompt, /Attached image\(s\) sent with this message: screen\.png/);
  assert.ok(ticket.timeline.some((event) => event.title === 'Manual prompt retry'));
});

test('manual prompt retry is unavailable for unrelated failures', async () => {
  const { handler, ticket, requests } = harness({
    state: 'failed',
    error: 'image_upload_failed: image_input_not_found',
  });
  assert.deepEqual(await handler.retryPrompt(ticket.id), {
    ok: false,
    error: 'prompt_retry_not_available',
  });
  assert.equal(requests.length, 0);
});

test('code changes use history and hold the researcher conversation for human review', async () => {
  const { handler, ticket, calls } = harness();
  await handler.handleEvent({
    ticketId: ticket.id,
    kind: 'reply',
    conversationUrl: 'https://claude.ai/chat/chat-123?source=helper',
    text: '^|output-results|^\n```text\nsrc/change.js\n<<<START\nconsole.log("done");\n<<<END\n```',
  });
  assert.equal(ticket.state, 'awaiting_human_review');
  assert.deepEqual(ticket.appliedFiles, ['src/change.js']);
  assert.equal(ticket.historyId, 'hist_1');
  assert.equal(ticket.conversationUrl, 'https://claude.ai/chat/chat-123');
  assert.equal(calls[0].mode, 'hold_for_review');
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
    assert.equal(calls[1].mode, 'hold_for_review');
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
    assert.equal(calls[0].mode, 'hold_for_review');
  }
});

test('Researcher awaiting_next state does not replace HelperTool human review', async () => {
  const { handler, ticket } = harness({ state: 'awaiting_human_review' });
  const result = await handler.handleEvent({
    ticketId: ticket.id,
    kind: 'state',
    from: 'llm_working',
    to: 'awaiting_next',
  });

  assert.equal(result.ignored, true);
  assert.equal(ticket.state, 'awaiting_human_review');
});

test('human-review follow-up is sent to the existing Researcher conversation', async () => {
  const { handler, ticket, calls, requests } = harness({
    state: 'awaiting_human_review',
    accountId: 'researcher-tab-3',
    serviceId: 'claude',
    conversationUrl: 'https://claude.ai/chat/chat-123',
    timeline: [{ at: 1, kind: 'reply', title: 'Earlier reply', text: 'Original changes.' }],
  });
  const result = await handler.sendFollowup(ticket.id, 'Polish the feature and add an edge case.');
  assert.equal(result.ok, true);
  assert.equal(ticket.state, 'prompting');
  assert.equal(calls[0].mode, 'send_followup');
  assert.equal(calls[0].text, 'Polish the feature and add an edge case.');
  assert.ok(calls[0].commandId);
  assert.equal(requests[0].route, '/jobs/tkt_test/resume');
  assert.equal(requests[0].body.accountId, 'researcher-tab-3');
  assert.equal(requests[0].body.conversationUrl, 'https://claude.ai/chat/chat-123');
  assert.ok(ticket.timeline.some((event) => event.title === 'Earlier reply'));
  assert.ok(ticket.timeline.some((event) => event.title === 'Human-review follow-up'));
});

test('concurrent human-review follow-up submissions send only one command', async () => {
  let releasePost;
  const { handler, ticket, calls } = harness({ state: 'awaiting_human_review' }, {
    bridgeClient: {
      post: async (route, body) => {
        if (route.endsWith('/resume')) {
          return { ok: true, job: { state: 'awaiting_next', awaitingHumanReview: true } };
        }
        calls.push(body);
        return new Promise((resolve) => {
          releasePost = resolve;
        });
      },
    },
  });
  const sending = handler.sendFollowup(ticket.id, 'Continue this task.');
  await new Promise((resolve) => setImmediate(resolve));
  const duplicate = await handler.sendFollowup(ticket.id, 'Continue this task.');
  assert.deepEqual(duplicate, { ok: false, error: 'followup_already_sending' });
  assert.equal(calls.length, 1);
  releasePost({ ok: true });
  assert.equal((await sending).ok, true);
});

test('follow-up failure is recorded on the ticket with a useful Researcher state', async () => {
  const { handler, ticket, calls } = harness({ state: 'awaiting_human_review' }, {
    bridgeClient: {
      post: async (route, body) => {
        calls.push({ route, body });
        if (route.endsWith('/resume')) {
          const error = new Error('POST /resume -> 409');
          error.body = { ok: false, reason: 'conversation_mismatch' };
          throw error;
        }
        return { ok: true };
      },
    },
  });
  const result = await handler.sendFollowup(ticket.id, 'Continue this task.');
  assert.equal(result.ok, false);
  assert.match(result.error, /different chat than this ticket/);
  assert.equal(ticket.state, 'awaiting_human_review');
  assert.equal(ticket.error, result.error);
  assert.equal(calls.length, 1);
  assert.match(calls[0].route, /\/resume$/);
});

test('duplicate delivery of a Researcher reply is processed only once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'helper-reply-idempotency-'));
  let applyCount = 0;
  try {
    const { handler, ticket } = harness({ state: 'llm_working', repoPath: dir }, {
      flowHistory: {
        applyWithHistory: async () => {
          applyCount += 1;
          return { created: ['src/change.js'], overwritten: [], patched: [], errors: [], historyId: 'hist_once' };
        },
      },
    });
    const event = {
      ticketId: ticket.id,
      eventId: 'job-1:reply-1',
      kind: 'reply',
      text: '^|output-results|^\n```text\nsrc/change.js\n<<<START\nconsole.log("done");\n<<<END\n```',
    };
    await handler.handleEvent(event);
    const replay = await handler.handleEvent(event);
    assert.equal(replay.duplicate, true);
    assert.equal(applyCount, 1);
    assert.deepEqual(ticket.processedEventIds, ['job-1:reply-1']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test('a reply that only describes the screenshot and asks what to do resends the task', async () => {
  const { handler, ticket, calls } = harness({
    images: [{ name: 'screen.png', mimeType: 'image/png', size: 12 }],
  });
  await handler.handleEvent({
    ticketId: ticket.id,
    kind: 'reply',
    text: 'I can see your IDE with no file open. What would you like help with? You can send a screenshot of an error.',
  });
  assert.equal(ticket.state, 'prompting');
  assert.equal(calls[0].mode, 'send_retry');
});
