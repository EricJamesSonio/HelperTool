const CSS_ID = 'ideWelcomeBotCss';
const PET_ID = 'ideBotPet';
const NAV_SELECTOR = '.navbar-row--primary';
const BOT_W = 120;
const BOT_H = 108;
const NAV_H = 30;
const NAV_PAD = 8;
const NAV_FEET = 3;
const JUMP_MS = 760;
const HOP_MS = 520;
const WALK_SPEED = 46;
const RUN_SPEED = 150;

const BOT_SVG =
  '<svg viewBox="0 0 20 18" width="120" height="108" shape-rendering="crispEdges" aria-hidden="true">' +
    '<rect class="pxb-shadow" x="5" y="17" width="10" height="1"/>' +
    '<rect class="pxb-dark pxb-leg-l" x="7" y="16" width="2" height="1"/>' +
    '<rect class="pxb-dark pxb-leg-r" x="11" y="16" width="2" height="1"/>' +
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

let pet = null;
let leanEl = null;
let flipEl = null;
let headEl = null;
let eyesEl = null;
let slot = null;
let home = null;
let mode = 'home';
let dest = 'home';
let act = 'idle';
let raf = 0;
let lookRaf = 0;
let last = 0;
let px = 0;
let py = 0;
let happyTimer = 0;
let landTimer = 0;
const pos = { x: -400, y: -400, s: 1 };
const roam = { x: 0, dir: 1, act: 'idle', until: 0, target: 0, hop: 0, hopStart: 0 };

function clamp(v) {
  return Math.max(-1, Math.min(1, v));
}

function between(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function rand(lo, hi) {
  return lo + Math.random() * (hi - lo);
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

function reduceMotion() {
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function ideOn() {
  return document.body.classList.contains('ide-mode');
}

function injectCss() {
  if (document.getElementById(CSS_ID)) return;
  const link = document.createElement('link');
  link.id = CSS_ID;
  link.rel = 'stylesheet';
  link.href = './styles/ide-welcome-bot.css';
  document.head.appendChild(link);
}

function place(x, y, s) {
  pos.x = x;
  pos.y = y;
  pos.s = s;
  pet.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) scale(' + s.toFixed(3) + ')';
}

function setAct(next) {
  if (act === next) return;
  act = next;
  pet.classList.remove('is-idle');
  pet.classList.remove('is-walk');
  pet.classList.remove('is-run');
  pet.classList.remove('is-air');
  pet.classList.add('is-' + next);
}

function setLook(look) {
  headEl.setAttribute('transform', 'translate(' + look.headX + ' 0)');
  eyesEl.setAttribute('transform', 'translate(' + look.eyeX + ' ' + look.eyeY + ')');
  leanEl.style.transform = 'translate(' + look.leanX + 'px,' + look.leanY + 'px)';
}

function setEyes(x) {
  eyesEl.setAttribute('transform', 'translate(' + x + ' 0)');
}

function setFace(dir, running) {
  flipEl.style.transform = 'scaleX(' + dir + ')' + (running ? ' rotate(5deg)' : '');
}

function resetPose() {
  setLook(lookAt(0, 0));
  setFace(1, false);
}

function slotPose() {
  if (!slot || !slot.getClientRects().length) return null;
  const r = slot.getBoundingClientRect();
  return { x: r.left, y: r.top, s: r.width / BOT_W };
}

function navRect() {
  const nav = document.querySelector(NAV_SELECTOR);
  if (!nav) return null;
  const r = nav.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? r : null;
}

function navMetrics(r) {
  const h = Math.max(18, Math.min(NAV_H, r.height - 6));
  const s = h / BOT_H;
  const w = BOT_W * s;
  const minX = r.left + NAV_PAD;
  return {
    h,
    s,
    w,
    y: r.bottom - h - NAV_FEET,
    minX,
    maxX: Math.max(minX, r.right - w - NAV_PAD),
  };
}

function frameHome() {
  const p = slotPose();
  if (!p) {
    pet.classList.add('is-off');
    return;
  }
  pet.classList.remove('is-off');
  place(p.x, p.y, p.s);
}

function nearTarget(m, lo, hi) {
  const side = Math.random() < 0.5 ? -1 : 1;
  const amount = rand(lo, hi);
  let t = roam.x + side * amount;
  if (t < m.minX || t > m.maxX) t = roam.x - side * amount;
  return between(t, m.minX, m.maxX);
}

function startMove(kind) {
  roam.act = kind;
  roam.dir = roam.target >= roam.x ? 1 : -1;
  setAct(kind);
  setFace(roam.dir, kind === 'run');
  setEyes(1);
}

function stopMove(now) {
  roam.act = 'idle';
  roam.until = now + rand(900, 3200);
  setAct('idle');
  setFace(roam.dir, false);
  setEyes(0);
}

function pickNext(now, m) {
  if (m.maxX - m.minX < 40) {
    roam.until = now + 2500;
    return;
  }
  const roll = Math.random();
  if (roll < 0.52) {
    roam.target = nearTarget(m, 120, 420);
    if (Math.abs(roam.target - roam.x) < 20) {
      roam.until = now + 800;
      return;
    }
    startMove('walk');
    return;
  }
  if (roll < 0.76) {
    roam.target = nearTarget(m, 400, 900);
    if (Math.abs(roam.target - roam.x) < 20) {
      roam.until = now + 800;
      return;
    }
    startMove('run');
    return;
  }
  if (roll < 0.9) {
    roam.act = 'hop';
    roam.hopStart = now;
    setAct('idle');
    return;
  }
  roam.until = now + rand(2200, 4500);
  if (Math.random() < 0.5) {
    roam.dir = -roam.dir;
    setFace(roam.dir, false);
  }
}

function frameRoam(now, dt) {
  const r = navRect();
  if (!r) {
    pet.classList.add('is-off');
    return;
  }
  pet.classList.remove('is-off');
  const m = navMetrics(r);
  roam.x = between(roam.x, m.minX, m.maxX);
  if (reduceMotion()) {
    roam.act = 'idle';
    roam.hop = 0;
    setAct('idle');
    place(roam.x, m.y, m.s);
    return;
  }
  if (roam.act === 'idle') {
    if (now >= roam.until) pickNext(now, m);
  } else if (roam.act === 'hop') {
    const k = (now - roam.hopStart) / HOP_MS;
    if (k >= 1) {
      roam.hop = 0;
      roam.act = 'idle';
      roam.until = now + rand(500, 1800);
    } else {
      roam.hop = Math.sin(Math.PI * k) * Math.max(8, m.h * 0.55);
    }
  } else {
    const step = (roam.act === 'run' ? RUN_SPEED : WALK_SPEED) * dt;
    roam.target = between(roam.target, m.minX, m.maxX);
    const diff = roam.target - roam.x;
    if (Math.abs(diff) <= step) {
      roam.x = roam.target;
      stopMove(now);
    } else {
      roam.dir = diff > 0 ? 1 : -1;
      roam.x += roam.dir * step;
    }
  }
  place(roam.x, m.y - roam.hop, m.s);
}

function frame(now) {
  raf = 0;
  if (!ideOn()) return;
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
  last = now;
  if (mode === 'home') frameHome();
  else if (mode === 'roam') frameRoam(now, dt);
  else return;
  raf = requestAnimationFrame(frame);
}

function ensureLoop() {
  if (raf || mode === 'jump') return;
  raf = requestAnimationFrame(frame);
}

function land(toNav) {
  mode = toNav ? 'roam' : 'home';
  setAct('idle');
  pet.classList.add('land');
  clearTimeout(landTimer);
  landTimer = setTimeout(() => pet.classList.remove('land'), 260);
  if (toNav) {
    roam.x = pos.x;
    roam.dir = 1;
    roam.act = 'idle';
    roam.until = performance.now() + 700;
    roam.hop = 0;
  }
  last = 0;
  ensureLoop();
}

function startJump() {
  cancelAnimationFrame(raf);
  raf = 0;
  const toNav = dest === 'nav';
  mode = 'jump';
  pet.classList.remove('is-off');
  setAct('air');
  resetPose();
  const from = { x: pos.x, y: pos.y, s: pos.s };
  const t0 = performance.now();
  const dur = reduceMotion() || !ideOn() ? 1 : JUMP_MS;
  let landX = null;
  const targetNow = () => {
    if (!toNav) return slotPose();
    const r = navRect();
    if (!r) return null;
    const m = navMetrics(r);
    if (landX === null) landX = from.x;
    return { x: between(landX, m.minX, m.maxX), y: m.y, s: m.s };
  };
  const step = (now) => {
    raf = 0;
    const to = targetNow();
    if (!to) {
      land(toNav);
      return;
    }
    const k = Math.max(0, Math.min(1, (now - t0) / dur));
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    const arc = Math.sin(Math.PI * k) * Math.max(36, Math.abs(to.y - from.y) * 0.25);
    place(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e - arc, from.s + (to.s - from.s) * e);
    if (k < 1) {
      raf = requestAnimationFrame(step);
      return;
    }
    land(toNav);
  };
  raf = requestAnimationFrame(step);
}

function retarget() {
  const want = home.hidden ? 'nav' : 'home';
  if (want === dest) return;
  dest = want;
  startJump();
}

function updateLook() {
  lookRaf = 0;
  if (mode !== 'home' || pet.classList.contains('is-off')) return;
  const b = pet.getBoundingClientRect();
  setLook(lookAt(px - (b.left + b.width / 2), py - (b.top + b.height / 2)));
}

function onPointer(e) {
  px = e.clientX;
  py = e.clientY;
  if (mode === 'home' && !lookRaf) lookRaf = requestAnimationFrame(updateLook);
}

function cheer() {
  pet.classList.add('happy');
  clearTimeout(happyTimer);
  happyTimer = setTimeout(() => pet.classList.remove('happy'), 900);
  if (mode === 'roam' && roam.act !== 'hop') {
    roam.act = 'hop';
    roam.hopStart = performance.now();
    setAct('idle');
    setFace(roam.dir, false);
    setEyes(0);
  }
}

function onClick(e) {
  if (!pet || mode === 'jump' || !ideOn() || pet.classList.contains('is-off')) return;
  const b = pet.getBoundingClientRect();
  const inside = e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom;
  if (inside) cheer();
}

export function mount(root) {
  const homeEl = root && root.querySelector('.ide-welcome-home');
  if (!homeEl || homeEl.querySelector('.ide-pxslot') || document.getElementById(PET_ID)) return;
  injectCss();
  home = homeEl;
  home.classList.add('ide-pxw');

  slot = document.createElement('div');
  slot.className = 'ide-pxslot';
  slot.setAttribute('aria-hidden', 'true');
  home.insertBefore(slot, home.firstChild);

  pet = document.createElement('div');
  pet.id = PET_ID;
  pet.className = 'ide-pet is-idle is-off';
  pet.setAttribute('aria-hidden', 'true');
  pet.innerHTML = '<span class="ide-pet-lean"><span class="ide-pet-flip">' + BOT_SVG + '</span></span>';
  document.body.appendChild(pet);

  leanEl = pet.querySelector('.ide-pet-lean');
  flipEl = pet.querySelector('.ide-pet-flip');
  headEl = pet.querySelector('.pxb-head');
  eyesEl = pet.querySelector('.pxb-eyes');

  dest = home.hidden ? 'nav' : 'home';
  mode = dest === 'nav' ? 'roam' : 'home';
  if (mode === 'roam') {
    const r = navRect();
    if (r) {
      const m = navMetrics(r);
      roam.x = m.minX + (m.maxX - m.minX) / 2;
      place(roam.x, m.y, m.s);
    }
    roam.until = performance.now() + 800;
  }
  ensureLoop();

  const homeObserver = new MutationObserver(retarget);
  homeObserver.observe(home, { attributes: true, attributeFilter: ['hidden'] });

  const bodyObserver = new MutationObserver(() => {
    last = 0;
    ensureLoop();
  });
  bodyObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  window.addEventListener('pointermove', onPointer, { capture: true, passive: true });
  document.documentElement.addEventListener('pointerleave', () => {
    if (mode === 'home') setLook(lookAt(0, 0));
  });
  document.addEventListener('click', onClick, true);
}