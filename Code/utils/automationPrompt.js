'use strict';

const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

let protocolPromise;

async function buildAutomationPrompt(ticket) {
  if (!protocolPromise) {
    const protocolPath = path.join(__dirname, '..', 'renderer', 'researcher', 'assist', 'protocol.mjs');
    protocolPromise = import(pathToFileURL(protocolPath).href);
  }
  const { PROTOCOL_PROMPT } = await protocolPromise;
  const repoEcho = encodeURIComponent(ticket.repoName);
  const imageNames = Array.isArray(ticket.images) ? ticket.images.map((image) => image.name) : [];
  const imageLines = imageNames.length
    ? ['', 'Attached image(s) sent with this message: ' + imageNames.join(', ')]
    : [];
  const prompt = [
    '<<<HELPER_JOB jobId=' + ticket.id + ' repo=' + repoEcho + '>>>',
    'You are the coding agent working through HelperTool for the user.',
    'HelperTool owns the local repository, reads files you request, and applies code you return. Do not claim to have edited files directly.',
    'Work only on the repository named below and follow the HelperTool response protocol included after the task.',
    'Repository name: ' + ticket.repoName,
    'Repository root path: ' + ticket.repoPath,
    'If you need files, request them using the protocol and include this exact line inside the request container: repo=' + repoEcho,
    'Return proposed changes using the required output format; use human review when a step cannot be performed through HelperTool.',
    '',
    'USER TASK',
    ticket.prompt,
    ...imageLines,
    '',
    PROTOCOL_PROMPT,
  ];
  if (ticket.serviceId === 'claude') {

    const skillPath = path.join(__dirname, '..', 'renderer', 'flowTool', 'AI_RULE_LATEST.md');
    const skillRules = fs.readFileSync(skillPath, 'utf8');
    prompt.splice(prompt.length - 1, 0,
      'Apply the Claude skill `/code-output-strict` for this task. Its HelperTool rules are included below; follow them directly and do not reply with a separate request to read the skill.',
      skillRules,
      'Additional skill rule: surgical targets must be named AST nodes (bare identifiers), never source lines or statements.',
      ''
    );
  }
  return prompt.join('\n');
}

module.exports = { buildAutomationPrompt };
