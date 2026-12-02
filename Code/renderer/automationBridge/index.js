import { getTemplate } from './template.js';
import { state as appState } from '../app_manager/appState.js';

let panel = null;
let pollInterval = null;
let activeJobs = new Map();

function ensurePanel() {
  if (panel) return panel;
  const holder = document.createElement('div');
  holder.innerHTML = getTemplate();
  panel = holder.firstElementChild;
  document.body.appendChild(panel);
  wire(panel);
  return panel;
}

function wire(root) {
  root.querySelector('#abCloseBtn').addEventListener('click', close);
  
  const btn = root.querySelector('#abSendBtn');
  btn.addEventListener('click', async () => {
    const accountId = root.querySelector('#abAccount').value;
    const prompt = root.querySelector('#abPrompt').value;
    if (!accountId || !prompt) return alert('Select an account and write a prompt.');
    if (!appState.selectedRepoPath) return alert('No repository selected in the main UI.');

    btn.disabled = true;
    btn.textContent = 'Sending...';
    
    const ticketId = 'tkt_' + Math.random().toString(36).slice(2, 8);
    const repoName = appState.selectedRepoPath.split(/[\\\\/]/).pop();
    
    const res = await window.electronAPI.automation.createJob({
      ticketId,
      repoPath: appState.selectedRepoPath,
      repoName,
      prompt,
      accountId
    });

    btn.disabled = false;
    btn.textContent = 'Send Ticket';

    if (res.ok) {
      root.querySelector('#abPrompt').value = '';
      addJobRow(ticketId, repoName, 'queued', prompt);
    } else {
      alert('Failed to create job: ' + res.error);
    }
  });
}

async function refreshAccounts() {
  const sel = panel.querySelector('#abAccount');
  const res = await window.electronAPI.automation.getAccounts();
  if (!res.ok) {
    sel.innerHTML = '<option value="">Researcher Tool offline</option>';
    return;
  }
  const accounts = res.accounts.filter(a => a.state === 'active' || a.state === 'asleep');
  if (!accounts.length) {
    sel.innerHTML = '<option value="">No accounts available</option>';
    return;
  }
  sel.innerHTML = accounts.map(a => 
    `<option value="${a.tabId}">${a.serviceName} (${a.state})</option>`
  ).join('');
}

function addJobRow(ticketId, repoName, status, promptText) {
  const list = panel.querySelector('#abJobs');
  const empty = list.querySelector('.ab-empty');
  if (empty) empty.remove();

  const row = document.createElement('div');
  row.className = 'ab-job-row';
  row.id = 'job-' + ticketId;
  row.innerHTML = \`
    <div class="ab-job-head">
      <span class="ab-job-title">\${repoName}</span>
      <span class="ab-job-badge" data-state="\${status}">\${status}</span>
    </div>
    <div class="ab-job-prompt">\${promptText}</div>
    <div class="ab-job-actions">
      <button class="ab-btn ab-cancel-btn">Cancel</button>
    </div>
  \`;
  
  row.querySelector('.ab-cancel-btn').addEventListener('click', async () => {
    await window.electronAPI.automation.cancelJob(ticketId);
    row.querySelector('.ab-job-badge').textContent = 'cancelled';
    row.querySelector('.ab-job-badge').dataset.state = 'failed';
  });

  list.prepend(row);
  activeJobs.set(ticketId, { row, status });
}

export async function open() {
  const p = ensurePanel();
  p.classList.add('open');
  
  const repoInput = p.querySelector('#abRepoPath');
  repoInput.value = appState.selectedRepoPath || 'No repo selected';

  await refreshAccounts();
  
  // Poll for updates every 3 seconds (very basic for now)
  if (pollInterval) clearInterval(pollInterval);
  pollInterval = setInterval(() => {
    // In a full implementation, we'd fetch the ticket states here.
    // For v1, we rely on the fact that the Helper Server stops the job on its end.
  }, 3000);
}

export function close() {
  if (panel) panel.classList.remove('open');
  if (pollInterval) clearInterval(pollInterval);
}

export function isOpen() {
  return !!(panel && panel.classList.contains('open'));
}