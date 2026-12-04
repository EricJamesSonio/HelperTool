'use strict';

const fs = require('fs');
const path = require('path');

const FILE_NAME = 'automation-prompt-templates.json';
const FALLBACK_ID = 'default';
const MAX_TEMPLATE_CHARS = 100000;

const PLACEHOLDERS = [
  { name: 'ticketId', description: 'Ticket id used in the job header' },
  { name: 'repoName', description: 'Name of the selected repository' },
  { name: 'repoEcho', description: 'Repository name, URL-encoded, for the repo= line' },
  { name: 'repoPath', description: 'Absolute path of the selected repository' },
  { name: 'task', description: 'The task typed in the ticket (required)' },
  { name: 'images', description: 'Names of attached images, empty when there are none' },
  { name: 'skillRules', description: 'Full code output rules from AI_RULE_LATEST.md' },
  { name: 'protocol', description: 'HelperTool marker protocol text' },
];

const PROVIDERS = [
  { id: 'claude', label: 'Claude' },
  { id: 'deepseek', label: 'DeepSeek' },
  { id: 'default', label: 'Other providers (fallback)' },
];

const CLAUDE_TEMPLATE = [
  '<<<HELPER_JOB jobId={{ticketId}} repo={{repoEcho}}>>>',
  'Apply the Claude skill `/code-output-strict` for this task.',
  'Work only on this repository.',
  'Repository name: {{repoName}}',
  'Repository root path: {{repoPath}}',
  'If you need files, include this exact line inside the request container: repo={{repoEcho}}',
  '',
  'USER TASK',
  '{{task}}',
  '{{images}}',
].join('\n');

const FULL_TEMPLATE = [
  '<<<HELPER_JOB jobId={{ticketId}} repo={{repoEcho}}>>>',
  'You are the coding agent working through HelperTool for the user.',
  'HelperTool owns the local repository, reads files you request, and applies code you return. Do not claim to have edited files directly.',
  'Work only on the repository named below and follow the HelperTool response protocol included after the task.',
  'Repository name: {{repoName}}',
  'Repository root path: {{repoPath}}',
  'If you need files, request them using the protocol and include this exact line inside the request container: repo={{repoEcho}}',
  'Return proposed changes using the required output format; use human review when a step cannot be performed through HelperTool.',
  '',
  'USER TASK',
  '{{task}}',
  '{{images}}',
  '',
  '{{skillRules}}',
  'Additional skill rule: surgical targets must be named AST nodes (bare identifiers), never source lines or statements.',
  '',
  '{{protocol}}',
].join('\n');

const DEFAULTS = {
  claude: CLAUDE_TEMPLATE,
  deepseek: FULL_TEMPLATE,
  default: FULL_TEMPLATE,
};

let filePath = '';
let overrides = null;

function init(app) {
  if (filePath) return;
  if (!app || typeof app.getPath !== 'function') throw new Error('app.getPath is required');
  filePath = path.join(app.getPath('userData'), FILE_NAME);
}

function load() {
  if (overrides) return overrides;
  const loaded = {};
  if (!filePath) return loaded;
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (data && data.templates && typeof data.templates === 'object') {
      for (const [id, text] of Object.entries(data.templates)) {
        if (typeof text === 'string' && text.trim()) loaded[id] = text;
      }
    }
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[PromptTemplates] starting with defaults:', err.message);
  }
  overrides = loaded;
  return overrides;
}

function persist(next) {
  if (!filePath) throw new Error('prompt_store_not_initialized');
  const tmp = filePath + '.' + process.pid + '.tmp';
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify({ templates: next }, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
  overrides = next;
}

function isKnownId(id) {
  return Object.prototype.hasOwnProperty.call(DEFAULTS, id);
}

function resolveId(serviceId) {
  const id = String(serviceId || '').trim().toLowerCase();
  return isKnownId(id) ? id : FALLBACK_ID;
}

function get(serviceId) {
  const id = resolveId(serviceId);
  return load()[id] || DEFAULTS[id];
}

function list() {
  const current = load();
  return PROVIDERS.map((provider) => ({
    id: provider.id,
    label: provider.label,
    template: current[provider.id] || DEFAULTS[provider.id],
    defaultTemplate: DEFAULTS[provider.id],
    customized: Boolean(current[provider.id]),
  }));
}

function save(id, template) {
  if (!isKnownId(id)) throw new Error('unknown_provider');
  if (typeof template !== 'string' || !template.trim()) throw new Error('Template cannot be empty.');
  if (template.length > MAX_TEMPLATE_CHARS) throw new Error('Template is too long.');
  if (!/\{\{\s*task\s*\}\}/.test(template)) {
    throw new Error('Template must contain {{task}}, otherwise the ticket task would not be sent.');
  }
  const next = Object.assign({}, load());
  if (template === DEFAULTS[id]) delete next[id];
  else next[id] = template;
  persist(next);
}

function reset(id) {
  if (!isKnownId(id)) throw new Error('unknown_provider');
  const next = Object.assign({}, load());
  delete next[id];
  persist(next);
  return DEFAULTS[id];
}

function render(template, vars) {
  return String(template).replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key) => (
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match
  ));
}

function usesPlaceholder(template, name) {
  return new RegExp('\\{\\{\\s*' + name + '\\s*\\}\\}').test(String(template));
}

module.exports = {
  init,
  get,
  list,
  save,
  reset,
  render,
  resolveId,
  usesPlaceholder,
  PLACEHOLDERS,
};