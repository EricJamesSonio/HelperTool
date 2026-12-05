const CSS_ID = 'ideWelcomeBotCss';

const BOT_SVG =
  '<svg viewBox="0 0 20 18" width="120" height="108" shape-rendering="crispEdges" aria-hidden="true">' +
    '<rect class="pxb-shadow" x="5" y="17" width="10" height="1"/>' +
    '<g class="pxb-bob">' +
      '<g class="pxb-body">' +
        '<rect class="pxb-dark" x="6" y="13" width="8" height="3"/>' +
        '<rect class="pxb-main" x="4" y="13" width="2" height="2"/>' +
        '<rect class="pxb-main" x="14" y="13" width="2" height="2"/>' +
        '<rect class="pxb-light" x="9" y="14" width="2" height="1"/>' +
      '</g>' +
      '<g class="pxb-head">' +
        '<rect class="pxb-light pxb-tip" x="9" y="0" width="2" height="2"/>' +
        '<rect class="pxb-dark" x="9" y="2" width="2" height="1"/>' +
        '<rect class="pxb-main" x="4" y="3" width="12" height="1"/>' +
        '<rect class="pxb-main" x="3" y="4" width="14" height="8"/>' +
        '<rect class="pxb-main" x="4" y="12" width="12" height="1"/>' +
        '<rect class="pxb-dark" x="1" y="6" width="2" height="4"/>' +
        '<rect class="pxb-dark" x="17" y="6" width="2" height="4"/>' +
        '<rect class="pxb-visor" x="4" y="5" width="12" height="6"/>' +
        '<g class="pxb-eyes">' +
          '<rect class="pxb-eye" x="6" y="6" width="2" height="3"/>' +
          '<rect class="pxb-eye" x="12" y="6" width="2" height="3"/>' +
        '</g>' +
      '</g>' +
    '</g>' +
  '</svg>';

function clamp(v) {
  return Math.max(-1, Math.min(1, v));
}

export function lookAt(dx, dy) {
  return {
    eyeX: Math.round(clamp(dx / 160) * 2) || 0,
    eyeY: Math.round(clamp(dy / 120)) || 0,
    headX: Math.round(clamp(dx / 420)) || 0,
    leanX: Math.round(clamp(dx / 600) * 20) || 0,
    leanY: Math.round(clamp(dy / 500) * 10) || 0,
  };
}

function injectCss() {
  if (document.getElementById(CSS_ID)) return;
  const link = document.createElement('link');
  link.id = CSS_ID;
  link.rel = 'stylesheet';
  link.href = './styles/ide-welcome-bot.css';
  document.head.appendChild(link);
}

export function mount(root) {
  const home = root && root.querySelector('.ide-welcome-home');
  if (!home || home.querySelector('.ide-pxbot')) return;
  injectCss();
  home.classList.add('ide-pxw');

  const bot = document.createElement('button');
  bot.type = 'button';
  bot.className = 'ide-pxbot';
  bot.title = 'Say hi';
  bot.setAttribute('aria-label', 'Pixel assistant');
  bot.innerHTML = BOT_SVG;
  home.insertBefore(bot, home.firstChild);

  const head = bot.querySelector('.pxb-head');
  const eyes = bot.querySelector('.pxb-eyes');
  let raf = 0;
  let px = 0;
  let py = 0;
  let happyTimer = 0;

  const apply = (look) => {
    head.setAttribute('transform', 'translate(' + look.headX + ' 0)');
    eyes.setAttribute('transform', 'translate(' + look.eyeX + ' ' + look.eyeY + ')');
    bot.style.transform = 'translate(' + look.leanX + 'px,' + look.leanY + 'px)';
  };

  const update = () => {
    raf = 0;
    if (!bot.getClientRects().length) return;
    const r = home.getBoundingClientRect();
    const b = bot.getBoundingClientRect();
    apply(lookAt(px - (r.left + r.width / 2), py - (b.top + b.height / 2)));
  };

  window.addEventListener('pointermove', (e) => {
    px = e.clientX;
    py = e.clientY;
    if (!raf) raf = requestAnimationFrame(update);
  }, { capture: true, passive: true });

  document.documentElement.addEventListener('pointerleave', () => apply(lookAt(0, 0)));

  bot.addEventListener('click', () => {
    bot.classList.add('happy');
    clearTimeout(happyTimer);
    happyTimer = setTimeout(() => bot.classList.remove('happy'), 900);
  });
}