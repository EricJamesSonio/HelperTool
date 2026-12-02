export function getTemplate() {
  return `
<div class="ab-panel" id="abPanel">
  <div class="ab-header">
    <div class="ab-title">Automation Controller</div>
    <span class="ab-badge" id="abStatus" data-state="idle">Idle</span>
    <div class="ab-spacer"></div>
    <button class="ab-close" id="abCloseBtn" title="Close (Esc)">&times;</button>
  </div>
  <div class="ab-body">
    <div class="ab-composer">
      <div class="ab-field">
        <label>Target Repo</label>
        <input type="text" id="abRepoPath" readonly placeholder="No repo selected" />
      </div>
      <div class="ab-field">
        <label>Account</label>
        <select id="abAccount">
          <option value="">Loading accounts...</option>
        </select>
      </div>
      <div class="ab-field">
        <label>Prompt</label>
        <textarea id="abPrompt" placeholder="Describe the task..." rows="5"></textarea>
      </div>
      <button class="ab-btn ab-primary" id="abSendBtn">Send Ticket</button>
    </div>
    <div class="ab-jobs" id="abJobs">
      <div class="ab-empty">No active jobs. Fill the form and click Send.</div>
    </div>
  </div>
</div>`;
}