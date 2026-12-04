'use strict';

const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const promptTemplates = require('./promptTemplates');

let protocolPromise;

async function loadProtocolPrompt() {
  if (!protocolPromise) {
    const protocolPath = path.join(__dirname, '..', 'renderer', 'researcher', 'assist', 'protocol.mjs');
    protocolPromise = import(pathToFileURL(protocolPath).href);
  }
  const { PROTOCOL_PROMPT } = await protocolPromise;
  return PROTOCOL_PROMPT;
}

function loadSkillRules() {
  const skillPath = path.join(__dirname, '..', 'renderer', 'flowTool', 'AI_RULE_LATEST.md');
  return fs.readFileSync(skillPath, 'utf8');
}

async function buildAutomationPrompt(ticket) {
  const template = promptTemplates.get(ticket.serviceId);
  const imageNames = Array.isArray(ticket.images) ? ticket.images.map((image) => image.name) : [];
  const vars = {
    ticketId: ticket.id,
    repoName: ticket.repoName,
    repoEcho: encodeURIComponent(ticket.repoName),
    repoPath: ticket.repoPath,
    task: ticket.prompt,
    images: imageNames.length
      ? 'Attached image(s) sent with this message: ' + imageNames.join(', ')
      : '',
    skillRules: promptTemplates.usesPlaceholder(template, 'skillRules') ? loadSkillRules() : '',
    protocol: promptTemplates.usesPlaceholder(template, 'protocol') ? await loadProtocolPrompt() : '',
  };
  return promptTemplates.render(template, vars);
}

module.exports = { buildAutomationPrompt };