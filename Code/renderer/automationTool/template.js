export function automationTemplate() {
  return `
    <div class="automation-tool">
      <form class="automation-tool-form">
        <label>Prompt<textarea name="prompt" rows="4" required placeholder="Describe the repository change"></textarea></label>
        <div class="automation-tool-selects">
          <label>Repository<select name="repo" required></select></label>
          <label>Researcher account<select name="account" required></select></label>
        </div>
        <div class="automation-tool-actions">
          <button type="submit" class="automation-tool-primary">Send ticket</button>
          <button type="button" data-action="toggle-tickets" aria-expanded="false" aria-controls="automation-ticket-groups">
            View tickets
          </button>
          <button type="button" data-action="refresh">Refresh</button>
          <span class="automation-tool-notice" role="status"></span>
        </div>
      </form>
      <section class="automation-tool-tickets" hidden>
        <div class="automation-tool-tickets-heading">
          <h2>Tickets</h2>
          <button type="button" data-action="new-ticket">New ticket</button>
        </div>
        <div class="automation-tool-filters">
          <label>Repository<select name="filterRepo"><option value="">All repositories</option></select></label>
        </div>
        <div class="automation-tool-ticket-groups" id="automation-ticket-groups"></div>
        <section class="automation-tool-ticket-detail" data-ticket-detail hidden></section>
      </section>
      <div class="automation-tool-confirm" data-remove-dialog hidden>
        <div class="automation-tool-confirm-card" role="dialog" aria-modal="true" aria-labelledby="automation-remove-title"
          aria-describedby="automation-remove-description">
          <h2 id="automation-remove-title">Remove ticket?</h2>
          <p id="automation-remove-description"></p>
          <div class="automation-tool-confirm-actions">
            <button type="button" data-action="cancel-remove">Keep ticket</button>
            <button type="button" class="automation-tool-danger" data-action="confirm-remove">Remove ticket</button>
          </div>
        </div>
      </div>
    </div>`;
}
