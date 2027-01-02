export function newTicketFormTemplate() {
  return `
    <div class="atk atk-modal-form" style="padding:0;max-width:none;margin:0">
      <p class="atk-muted">Describe the repository change. The selected AI account works on it step by step and you review the result.</p>
      <label class="atk-field">
        <span class="atk-label">Prompt</span>
        <textarea name="prompt" rows="7" required placeholder="Describe the repository change"></textarea>
      </label>
      <div class="atk-field">
        <span class="atk-label">Images (optional)</span>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <button type="button" class="atk-btn" data-images-add>Import images</button>
          <span class="atk-muted">or paste an image anywhere in this window</span>
        </div>
        <input type="file" name="imageFile" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden>
        <span class="atk-muted" data-images-note></span>
        <div data-images-list style="display:flex;flex-direction:column;gap:8px"></div>
      </div>
      <label class="atk-field">
        <span class="atk-label">Send to</span>
        <select name="target"></select>
        <span class="atk-muted" data-target-note></span>
      </label>
      <div class="atk-grid">
        <label class="atk-field">
          <span class="atk-label">Repository</span>
          <select name="repo" required></select>
        </label>
        <label class="atk-field">
          <span class="atk-label">Researcher account</span>
          <select name="account" required></select>
        </label>
      </div>
    </div>`;
}

export function promptStationTemplate() {
  return `
    <div class="atk atk-modal-form" style="padding:0;max-width:none;margin:0">
      <p class="atk-muted">This is the first prompt sent for every new ticket. Each provider has its own template, chosen by the service of the selected account.</p>
      <label class="atk-field">
        <span class="atk-label">Provider</span>
        <select name="provider"></select>
      </label>
      <label class="atk-field">
        <span class="atk-label">Template</span>
        <textarea name="template" rows="16" spellcheck="false" style="font-family:monospace;width:100%"></textarea>
      </label>
      <div class="atk-muted" data-placeholders style="display:flex;flex-direction:column;gap:2px"></div>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <button type="button" class="atk-btn" data-prompt-reset>Reset to default</button>
        <span class="atk-muted" data-prompt-note></span>
      </div>
    </div>`;
}

export function automationTemplate() {
  return `
    <div class="atk automation-tool">
      <div class="atk-toolbar">
        <div class="atk-tabs" role="tablist">
          <button type="button" class="atk-tab" role="tab" data-view="tickets">
            Tickets
            <span class="atk-count" data-count hidden></span>
            <span class="atk-count atk-count--warn" data-review hidden></span>
          </button>
          <button type="button" class="atk-tab" role="tab" data-view="passive">
            Passive
            <span class="atk-count" data-passive-count hidden></span>
            <span class="atk-count atk-count--warn" data-passive-review hidden></span>
          </button>
        </div>
        <div class="atk-toolbar-right">
          <span class="atk-notice automation-tool-notice" role="status"></span>
          <button type="button" class="atk-btn atk-btn--primary" data-action="new-ticket">New ticket</button>
          <button type="button" class="atk-btn atk-btn--ghost" data-action="prompts">Prompts</button>
          <button type="button" class="atk-btn atk-btn--ghost" data-action="refresh">Refresh</button>
          <button type="button" class="atk-btn atk-btn--ghost" data-action="close-panel" aria-label="Close Automation">Close</button>
        </div>
      </div>

      <section class="atk-pane" data-pane="tickets">
        <div class="atk-filters">
          <input type="search" name="query" class="atk-search" placeholder="Search tickets by title, repo or prompt" autocomplete="off">
          <select name="filterRepo" class="atk-filter-repo"><option value="">All repositories</option></select>
        </div>
        <div class="atk-chips" data-chips></div>
        <div class="atk-list" data-list></div>
      </section>

      <section class="atk-pane" data-pane="detail" hidden></section>

      <div class="atk-confirm automation-tool-confirm" data-remove-dialog hidden>
        <div class="atk-confirm-card" role="dialog" aria-modal="true" aria-labelledby="automation-remove-title"
          aria-describedby="automation-remove-description">
          <h2 id="automation-remove-title">Remove ticket?</h2>
          <p id="automation-remove-description"></p>
          <div class="atk-confirm-actions">
            <button type="button" class="atk-btn" data-action="cancel-remove">Keep ticket</button>
            <button type="button" class="atk-btn atk-btn--danger-solid" data-action="confirm-remove">Remove ticket</button>
          </div>
        </div>
      </div>
    </div>`;
}