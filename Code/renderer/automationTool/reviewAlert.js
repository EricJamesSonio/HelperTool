const STACK_ID = 'atkReviewAlerts';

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

function chime() {
  try {
    const context = new AudioContext();
    const gain = context.createGain();
    gain.gain.value = 0.08;
    gain.connect(context.destination);
    [660, 880].forEach((frequency, index) => {
      const tone = context.createOscillator();
      tone.frequency.value = frequency;
      tone.connect(gain);
      tone.start(context.currentTime + index * 0.18);
      tone.stop(context.currentTime + index * 0.18 + 0.15);
    });
    setTimeout(() => context.close(), 600);
  } catch (err) {
    console.warn('[Automation] Could not play the review sound:', err);
  }
}

function stack() {
  let el = document.getElementById(STACK_ID);
  if (el) return el;
  el = document.createElement('div');
  el.id = STACK_ID;
  el.setAttribute('role', 'alert');
  el.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:10050;display:flex;flex-direction:column;gap:8px;width:300px';
  document.body.appendChild(el);
  return el;
}

async function openTicket(ticketId) {
  if (document.body.classList.contains('rs-open')) {
    const researcher = await import('../researcherUI.js');
    researcher.close();
  }
  const tool = await import('./index.js');
  await tool.open(ticketId);
}

export function showReviewAlert(ticket) {
  if (!isNewReview(ticket)) return;

  const card = document.createElement('div');
  card.style.cssText = 'display:flex;gap:8px;align-items:flex-start;padding:12px;border-radius:10px;'
    + 'border:1px solid var(--yellow, #fbbf24);background:var(--bg-elevated, #0f1929);box-shadow:0 8px 24px rgba(0,0,0,.4)';

  const open = document.createElement('button');
  open.type = 'button';
  open.style.cssText = 'flex:1;min-width:0;border:0;background:none;padding:0;text-align:left;cursor:pointer;color:var(--text-primary, #eef2ff)';
  const heading = document.createElement('strong');
  heading.style.cssText = 'display:block;color:var(--yellow, #fbbf24)';
  heading.textContent = 'Human review needed';
  const detail = document.createElement('span');
  detail.style.cssText = 'display:block;font-size:12px;overflow-wrap:anywhere';
  detail.textContent = [ticket.repoName, ticket.title].filter(Boolean).join(' \u00b7 ');
  open.append(heading, detail);
  open.addEventListener('click', () => {
    card.remove();
    openTicket(ticket.id).catch((err) => console.error('[Automation] Could not open the ticket:', err));
  });

  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.textContent = '\u00d7';
  dismiss.setAttribute('aria-label', 'Dismiss');
  dismiss.style.cssText = 'border:0;background:none;cursor:pointer;color:var(--text-muted, #8a93ad);font-size:16px';
  dismiss.addEventListener('click', () => card.remove());

  card.append(open, dismiss);
  stack().appendChild(card);
  chime();
}