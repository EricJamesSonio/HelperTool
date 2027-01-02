export function createReviewTracker() {
  const seen = new Set();
  return (ticket) => {
    if (!ticket || ticket.state !== 'awaiting_human_review' || ticket.reviewAcked) return false;
    const events = Array.isArray(ticket.events) ? ticket.events : [];
    const entered = [...events].reverse().find((event) => event && event.to === 'awaiting_human_review');
    const key = ticket.id + ':' + (entered ? entered.at : 0);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
}

const isNewReview = createReviewTracker();

export async function openTicket(ticketId) {
  if (document.body.classList.contains('rs-open')) {
    const researcher = await import('../researcherUI.js');
    researcher.close();
  }
  const tool = await import('./index.js');
  await tool.open(ticketId);
}

export function showReviewAlert(ticket) {
  if (!isNewReview(ticket)) return;

  try {
    const notification = new Notification('Human review needed', {
      body: [ticket.repoName, ticket.title].filter(Boolean).join(' \u00b7 '),
      tag: 'automation-review-' + ticket.id,
    });
    notification.onclick = () => {
      window.focus();
      openTicket(ticket.id).catch((err) => console.error('[Automation] Could not open the ticket:', err));
    };
  } catch (err) {
    console.warn('[Automation] Could not show the review notification:', err);
  }
}