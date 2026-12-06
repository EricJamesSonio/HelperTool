import * as botStore from './botSettings.js';

const CSS_ID = 'ideWelcomeBotCss';
const NAV_SELECTOR = '.navbar-row--primary';
const STATUS_SELECTOR = '.ide-status';
const OBSTACLE_SELECTOR = 'button, input, select, textarea, a, .search-container, .generate-split-btn';
const BOT_W = 120;
const BOT_H = 108;
const NAV_H = 30;
const NAV_PAD = 8;
const NAV_FEET = 3;
const BOTTOM_FEET = 2;
const FALLBACK_BAR_H = 24;
const OBSTACLE_GAP = 6;
const MIN_SEGMENT = 10;
const OBSTACLE_TTL_MS = 250;
const JUMP_MS = 760;
const HOP_MS = 520;
const WALK_SPEED = 46;
const RUN_SPEED = 150;
const HOME_Z = '5';
const NAV_Z = '100000';
const HOME_GAP = 24;
const SPAWN_DROP = 80;
const LEAVE_MS = 560;
const SWITCH_CHANCE = 0.18;

const GEAR_SVG =
  '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M2 4.5h7M12 4.5h2M2 11.5h2M7 11.5h7"/>' +
    '<circle cx="10.5" cy="4.5" r="1.5"/>' +
    '<circle cx="5.5" cy="11.5" r="1.5"/>' +
  '</svg>';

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

const SVG_OPEN = '<svg viewBox="0 0 20 18" width="120" height="108" shape-rendering="crispEdges" aria-hidden="true">';

function wrapSvg(inner) {
  return SVG_OPEN + inner + '</svg>';
}

const BOT_SLIM = wrapSvg(
  '<rect class="pxb-shadow" x="6" y="17" width="8" height="1"/>' +
  '<rect class="pxb-dark pxb-leg-l" x="8" y="16" width="1" height="1"/>' +
  '<rect class="pxb-dark pxb-leg-r" x="11" y="16" width="1" height="1"/>' +
  '<g class="pxb-bob">' +
    '<g class="pxb-body">' +
      '<rect class="pxb-dark" x="8" y="13" width="4" height="3"/>' +
      '<rect class="pxb-main" x="6" y="13" width="2" height="2"/>' +
      '<rect class="pxb-main" x="12" y="13" width="2" height="2"/>' +
      '<rect class="pxb-light" x="9" y="14" width="2" height="1"/>' +
    '</g>' +
    '<g class="pxb-head">' +
      '<rect class="pxb-light pxb-tip" x="9" y="0" width="2" height="2"/>' +
      '<rect class="pxb-dark" x="9" y="2" width="2" height="1"/>' +
      '<rect class="pxb-main" x="6" y="3" width="8" height="1"/>' +
      '<rect class="pxb-main" x="5" y="4" width="10" height="8"/>' +
      '<rect class="pxb-main" x="6" y="12" width="8" height="1"/>' +
      '<rect class="pxb-dark" x="3" y="6" width="2" height="4"/>' +
      '<rect class="pxb-dark" x="15" y="6" width="2" height="4"/>' +
      '<rect class="pxb-visor" x="6" y="5" width="8" height="6"/>' +
      '<g class="pxb-eyes">' +
        '<rect class="pxb-eye" x="8" y="6" width="1" height="3"/>' +
        '<rect class="pxb-eye" x="11" y="6" width="1" height="3"/>' +
      '</g>' +
    '</g>' +
  '</g>'
);

const BOT_FAT = wrapSvg(
  '<rect class="pxb-shadow" x="2" y="17" width="16" height="1"/>' +
  '<rect class="pxb-dark pxb-leg-l" x="5" y="16" width="3" height="1"/>' +
  '<rect class="pxb-dark pxb-leg-r" x="12" y="16" width="3" height="1"/>' +
  '<g class="pxb-bob">' +
    '<g class="pxb-body">' +
      '<rect class="pxb-dark" x="4" y="12" width="12" height="4"/>' +
      '<rect class="pxb-main" x="1" y="12" width="3" height="3"/>' +
      '<rect class="pxb-main" x="16" y="12" width="3" height="3"/>' +
      '<rect class="pxb-light" x="8" y="14" width="4" height="1"/>' +
    '</g>' +
    '<g class="pxb-head">' +
      '<rect class="pxb-light pxb-tip" x="9" y="0" width="2" height="2"/>' +
      '<rect class="pxb-dark" x="9" y="2" width="2" height="1"/>' +
      '<rect class="pxb-main" x="3" y="3" width="14" height="1"/>' +
      '<rect class="pxb-main" x="2" y="4" width="16" height="7"/>' +
      '<rect class="pxb-main" x="3" y="11" width="14" height="1"/>' +
      '<rect class="pxb-dark" x="0" y="5" width="2" height="4"/>' +
      '<rect class="pxb-dark" x="18" y="5" width="2" height="4"/>' +
      '<rect class="pxb-visor" x="3" y="5" width="14" height="5"/>' +
      '<g class="pxb-eyes">' +
        '<rect class="pxb-eye" x="6" y="6" width="2" height="3"/>' +
        '<rect class="pxb-eye" x="12" y="6" width="2" height="3"/>' +
      '</g>' +
    '</g>' +
  '</g>'
);

const BOT_TWIN = wrapSvg(
  '<rect class="pxb-shadow" x="4" y="17" width="12" height="1"/>' +
  '<rect class="pxb-dark pxb-leg-l" x="6" y="16" width="2" height="1"/>' +
  '<rect class="pxb-dark pxb-leg-r" x="12" y="16" width="2" height="1"/>' +
  '<g class="pxb-bob">' +
    '<g class="pxb-body">' +
      '<rect class="pxb-dark" x="5" y="13" width="10" height="3"/>' +
      '<rect class="pxb-main" x="3" y="13" width="2" height="2"/>' +
      '<rect class="pxb-main" x="15" y="13" width="2" height="2"/>' +
      '<rect class="pxb-light" x="9" y="14" width="2" height="1"/>' +
    '</g>' +
    '<g class="pxb-head">' +
      '<rect class="pxb-light pxb-tip" x="4" y="1" width="2" height="2"/>' +
      '<rect class="pxb-light pxb-tip" x="14" y="1" width="2" height="2"/>' +
      '<rect class="pxb-dark" x="9" y="7" width="2" height="3"/>' +
      '<rect class="pxb-main" x="2" y="3" width="6" height="1"/>' +
      '<rect class="pxb-main" x="1" y="4" width="8" height="8"/>' +
      '<rect class="pxb-main" x="2" y="12" width="6" height="1"/>' +
      '<rect class="pxb-main" x="12" y="3" width="6" height="1"/>' +
      '<rect class="pxb-main" x="11" y="4" width="8" height="8"/>' +
      '<rect class="pxb-main" x="12" y="12" width="6" height="1"/>' +
      '<rect class="pxb-visor" x="2" y="5" width="6" height="6"/>' +
      '<rect class="pxb-visor" x="12" y="5" width="6" height="6"/>' +
      '<g class="pxb-eyes">' +
        '<rect class="pxb-eye" x="3" y="6" width="1" height="3"/>' +
        '<rect class="pxb-eye" x="6" y="6" width="1" height="3"/>' +
        '<rect class="pxb-eye" x="13" y="6" width="1" height="3"/>' +
        '<rect class="pxb-eye" x="16" y="6" width="1" height="3"/>' +
      '</g>' +
    '</g>' +
  '</g>'
);

const BOT_CYCLOPS = wrapSvg(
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
        '<rect class="pxb-eye" x="8" y="6" width="4" height="3"/>' +
      '</g>' +
    '</g>' +
  '</g>'
);

const SHAPE_SVG = {
  classic: BOT_SVG,
  slim: BOT_SLIM,
  fat: BOT_FAT,
  twin: BOT_TWIN,
  cyclops: BOT_CYCLOPS,
};

let home = null;
let slot = null;
let mounted = false;
let px = 0;
let py = 0;
let lookRaf = 0;
let obstacleCache = { at: 0, list: [] };
let order = [];
const bots = new Map();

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
  botStore.injectCss();
  if (document.getElementById(CSS_ID)) return;
  const link = document.createElement('link');
  link.id = CSS_ID;
  link.rel = 'stylesheet';
  link.href = './styles/ide-welcome-bot.css';
  document.head.appendChild(link);
}

function cleanZone(zone) {
  return zone === 'bottom' || zone === 'both' ? zone : 'nav';
}

function pickSurface(zone) {
  if (zone === 'bottom') return 'bottom';
  if (zone === 'both') return Math.random() < 0.5 ? 'nav' : 'bottom';
  return 'nav';
}

function surfaceFor(b) {
  if (b.zone === 'bottom') return 'bottom';
  if (b.zone === 'nav') return 'nav';
  return b.surface === 'bottom' ? 'bottom' : 'nav';
}

function place(b, x, y, s) {
  b.pos.x = x;
  b.pos.y = y;
  b.pos.s = s;
  b.pet.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) scale(' + s.toFixed(3) + ')';
}

function setAct(b, next) {
  if (b.act === next) return;
  b.act = next;
  b.pet.classList.remove('is-idle');
  b.pet.classList.remove('is-walk');
  b.pet.classList.remove('is-run');
  b.pet.classList.remove('is-air');
  b.pet.classList.add('is-' + next);
}

function applyLayer(b) {
  const atHome = b.mode === 'home' || (b.mode === 'jump' && b.dest === 'home');
  b.pet.style.zIndex = atHome ? HOME_Z : NAV_Z;
  b.pet.classList.toggle('in-nav', !atHome);
}

function applyColor(b, color) {
  if (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)) {
    b.pet.style.setProperty('--accent', color);
    b.pet.style.setProperty('--accent-glow', 'color-mix(in srgb, ' + color + ' 40%, transparent)');
  } else {
    b.pet.style.removeProperty('--accent');
    b.pet.style.removeProperty('--accent-glow');
  }
}

function applyShape(b, shape) {
  const key = SHAPE_SVG[shape] ? shape : 'classic';
  if (b.shape === key) return;
  b.shape = key;
  b.flip.innerHTML = SHAPE_SVG[key];
  b.head = b.pet.querySelector('.pxb-head');
  b.eyes = b.pet.querySelector('.pxb-eyes');
}

function setLook(b, look) {
  b.head.setAttribute('transform', 'translate(' + look.headX + ' 0)');
  b.eyes.setAttribute('transform', 'translate(' + look.eyeX + ' ' + look.eyeY + ')');
  b.lean.style.transform = 'translate(' + look.leanX + 'px,' + look.leanY + 'px)';
}

function setEyes(b, x) {
  b.eyes.setAttribute('transform', 'translate(' + x + ' 0)');
}

function setFace(b, dir, running) {
  b.flip.style.transform = 'scaleX(' + dir + ')' + (running ? ' rotate(5deg)' : '');
}

function resetPose(b) {
  setLook(b, lookAt(0, 0));
  setFace(b, 1, false);
}

function slotPose() {
  if (!slot || !slot.getClientRects().length) return null;
  const r = slot.getBoundingClientRect();
  return { x: r.left, y: r.top, s: r.width / BOT_W };
}

function homePose(b) {
  const p = slotPose();
  if (!p) return null;
  const k = Math.max(0, order.indexOf(b.id));
  if (!k) return p;
  const side = k % 2 ? 1 : -1;
  const step = Math.ceil(k / 2);
  const w = BOT_W * p.s;
  const x = between(p.x + side * step * (w + HOME_GAP), 4, Math.max(4, window.innerWidth - w - 4));
  const y = p.y + ((k % 3) - 1) * 14 * p.s;
  return { x, y, s: p.s };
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

function bottomMetrics(r) {
  const h = NAV_H;
  const s = h / BOT_H;
  const w = BOT_W * s;
  const minX = r.left + NAV_PAD;
  return {
    h,
    s,
    w,
    y: r.top - h + BOTTOM_FEET,
    minX,
    maxX: Math.max(minX, r.right - w - NAV_PAD),
  };
}

function obstaclesOf(nav) {
  const now = performance.now();
  if (now - obstacleCache.at < OBSTACLE_TTL_MS) return obstacleCache.list;
  const list = [];
  nav.querySelectorAll(OBSTACLE_SELECTOR).forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return;
    list.push([r.left, r.right]);
  });
  obstacleCache = { at: now, list };
  return list;
}

function freeSegments(m, obstacles) {
  const blocked = obstacles
    .map((o) => [o[0] - m.w - OBSTACLE_GAP, o[1] + OBSTACLE_GAP])
    .sort((a, c) => a[0] - c[0]);
  const segs = [];
  let cur = m.minX;
  for (const o of blocked) {
    if (o[1] <= cur) continue;
    if (o[0] > cur) segs.push({ lo: cur, hi: Math.min(o[0], m.maxX) });
    cur = Math.max(cur, o[1]);
    if (cur > m.maxX) break;
  }
  if (cur <= m.maxX) segs.push({ lo: cur, hi: m.maxX });
  return segs.filter((s) => s.hi - s.lo >= MIN_SEGMENT);
}

function navLayout() {
  const nav = document.querySelector(NAV_SELECTOR);
  if (!nav) return null;
  const r = nav.getBoundingClientRect();
  if (!(r.width > 0 && r.height > 0)) return null;
  const m = navMetrics(r);
  return { r, m, segs: freeSegments(m, obstaclesOf(nav)) };
}

function bottomLayout() {
  const el = document.querySelector(STATUS_SELECTOR);
  let r = el ? el.getBoundingClientRect() : null;
  if (!r || !(r.width > 0 && r.height > 0)) {
    const w = window.innerWidth;
    const h = window.innerHeight;
    r = { left: 0, right: w, width: w, top: h - FALLBACK_BAR_H, bottom: h, height: FALLBACK_BAR_H };
  }
  const m = bottomMetrics(r);
  return { r, m, segs: [{ lo: m.minX, hi: m.maxX }] };
}

function layout(surface) {
  return surface === 'bottom' ? bottomLayout() : navLayout();
}

function segIndexAt(x, segs) {
  for (let i = 0; i < segs.length; i += 1) {
    if (x >= segs[i].lo - 1 && x <= segs[i].hi + 1) return i;
  }
  return -1;
}

function nearestFree(x, segs) {
  let best = x;
  let bestDist = Infinity;
  for (const s of segs) {
    const c = between(x, s.lo, s.hi);
    const d = Math.abs(c - x);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

function navXFor(segs, pref) {
  if (!segs.length) return null;
  let total = 0;
  for (const s of segs) total += s.hi - s.lo;
  let t = pref * total;
  for (const s of segs) {
    const len = s.hi - s.lo;
    if (t <= len) return s.lo + t;
    t -= len;
  }
  return segs[segs.length - 1].hi;
}

function surfaceTarget(b, surface, fromX) {
  const L = layout(surface);
  if (!L) return null;
  let x;
  if (fromX === null || fromX === undefined) {
    const px2 = navXFor(L.segs, b.pref);
    x = px2 === null ? L.m.minX : px2;
  } else {
    x = L.segs.length ? nearestFree(fromX, L.segs) : L.m.minX;
  }
  return { x, y: L.m.y, s: L.m.s };
}

function frameHome(b) {
  const p = homePose(b);
  if (!p) {
    b.pet.classList.add('is-off');
    return;
  }
  b.pet.classList.remove('is-off');
  place(b, p.x, p.y, p.s);
}

function startMove(b, kind) {
  const r = b.roam;
  r.act = kind;
  r.dir = r.target >= r.x ? 1 : -1;
  setAct(b, kind);
  setFace(b, r.dir, kind === 'run');
  setEyes(b, 1);
}

function stopMove(b, now) {
  const r = b.roam;
  r.act = 'idle';
  r.until = now + rand(900, 3200);
  setAct(b, 'idle');
  setFace(b, r.dir, false);
  setEyes(b, 0);
}

function startLeap(b, now, toX, barRect) {
  const r = b.roam;
  r.from = r.x;
  r.to = toX;
  r.t0 = now;
  r.dur = between(480 + Math.abs(toX - r.x) * 0.9, 520, 1400);
  r.lift = Math.max(barRect.height * 0.9, 34);
  r.dir = toX >= r.x ? 1 : -1;
  r.act = 'leap';
  setAct(b, 'air');
  setFace(b, r.dir, false);
  setEyes(b, 1);
}

function pickNear(b, seg, lo, hi) {
  const r = b.roam;
  const side = Math.random() < 0.5 ? -1 : 1;
  const amount = rand(lo, hi);
  let t = r.x + side * amount;
  if (t < seg.lo || t > seg.hi) t = r.x - side * amount;
  return between(t, seg.lo, seg.hi);
}

function switchSurface(b) {
  b.roam.hop = 0;
  b.roam.act = 'idle';
  b.dest = b.surface === 'bottom' ? 'nav' : 'bottom';
  startJump(b);
}

function pickNext(b, now, barRect, segs, idx) {
  const r = b.roam;
  if (b.zone === 'both' && Math.random() < SWITCH_CHANCE) {
    switchSurface(b);
    return;
  }
  const seg = segs[idx];
  const others = segs.filter((s, i) => i !== idx);
  const width = seg.hi - seg.lo;
  const leapChance = width < 60 ? 0.7 : 0.28;
  if (others.length && Math.random() < leapChance) {
    const dst = others[Math.floor(Math.random() * others.length)];
    startLeap(b, now, rand(dst.lo, dst.hi), barRect);
    return;
  }
  if (width < 24) {
    r.act = 'hop';
    r.hopStart = now;
    setAct(b, 'idle');
    return;
  }
  const roll = Math.random();
  if (roll < 0.52) {
    r.target = pickNear(b, seg, 80, 360);
    if (Math.abs(r.target - r.x) < 16) {
      r.until = now + 800;
      return;
    }
    startMove(b, 'walk');
    return;
  }
  if (roll < 0.76) {
    r.target = pickNear(b, seg, 300, 800);
    if (Math.abs(r.target - r.x) < 16) {
      r.until = now + 800;
      return;
    }
    startMove(b, 'run');
    return;
  }
  if (roll < 0.9) {
    r.act = 'hop';
    r.hopStart = now;
    setAct(b, 'idle');
    return;
  }
  r.until = now + rand(2200, 4500);
  if (Math.random() < 0.5) {
    r.dir = -r.dir;
    setFace(b, r.dir, false);
  }
}

function finishLeap(b, now, segs) {
  const r = b.roam;
  r.x = nearestFree(r.to, segs);
  r.hop = 0;
  r.act = 'idle';
  r.until = now + rand(700, 2200);
  setAct(b, 'idle');
  setFace(b, r.dir, false);
  setEyes(b, 0);
  b.pet.classList.add('land');
  clearTimeout(b.landTimer);
  b.landTimer = setTimeout(() => b.pet.classList.remove('land'), 260);
}

function frameRoam(b, now, dt) {
  const L = layout(b.surface);
  if (!L || !L.segs.length) {
    b.pet.classList.add('is-off');
    return;
  }
  b.pet.classList.remove('is-off');
  const r = b.roam;
  const barRect = L.r;
  const m = L.m;
  const segs = L.segs;
  r.x = between(r.x, m.minX, m.maxX);

  if (reduceMotion()) {
    r.act = 'idle';
    r.hop = 0;
    r.x = nearestFree(r.x, segs);
    setAct(b, 'idle');
    place(b, r.x, m.y, m.s);
    return;
  }

  if (r.act === 'leap') {
    const k = (now - r.t0) / r.dur;
    if (k >= 1) {
      finishLeap(b, now, segs);
    } else {
      r.x = r.from + (r.to - r.from) * k;
      r.hop = Math.sin(Math.PI * k) * r.lift;
    }
    place(b, r.x, m.y - r.hop, m.s);
    return;
  }

  let idx = segIndexAt(r.x, segs);
  if (idx < 0) {
    const nx = nearestFree(r.x, segs);
    if (Math.abs(nx - r.x) < 6) {
      r.x = nx;
      idx = segIndexAt(nx, segs);
    } else {
      r.hop = 0;
      startLeap(b, now, nx, barRect);
      place(b, r.x, m.y, m.s);
      return;
    }
  }
  const seg = segs[idx];

  if (r.act === 'idle') {
    if (now >= r.until) pickNext(b, now, barRect, segs, idx);
    if (b.mode === 'jump') return;
  } else if (r.act === 'hop') {
    const k = (now - r.hopStart) / HOP_MS;
    if (k >= 1) {
      r.hop = 0;
      r.act = 'idle';
      r.until = now + rand(500, 1800);
    } else {
      r.hop = Math.sin(Math.PI * k) * Math.max(8, m.h * 0.55);
    }
  } else {
    const step = (r.act === 'run' ? RUN_SPEED : WALK_SPEED) * dt;
    r.target = between(r.target, seg.lo, seg.hi);
    const diff = r.target - r.x;
    if (Math.abs(diff) <= step) {
      r.x = r.target;
      stopMove(b, now);
    } else {
      r.dir = diff > 0 ? 1 : -1;
      r.x += r.dir * step;
    }
    r.x = between(r.x, seg.lo, seg.hi);
  }
  place(b, r.x, m.y - r.hop, m.s);
}

function frame(b, now) {
  b.raf = 0;
  if (b.leaving || !ideOn()) return;
  const dt = b.last ? Math.min(0.05, (now - b.last) / 1000) : 0.016;
  b.last = now;
  if (b.mode === 'home') frameHome(b);
  else if (b.mode === 'roam') frameRoam(b, now, dt);
  else return;
  if (b.mode === 'jump') return;
  b.raf = requestAnimationFrame(b.tick);
}

function ensureLoop(b) {
  if (b.raf || b.mode === 'jump' || b.leaving) return;
  b.raf = requestAnimationFrame(b.tick);
}

function land(b, dest) {
  const toSurface = dest !== 'home';
  b.mode = toSurface ? 'roam' : 'home';
  if (toSurface) b.surface = dest;
  setAct(b, 'idle');
  applyLayer(b);
  b.pet.classList.add('land');
  clearTimeout(b.landTimer);
  b.landTimer = setTimeout(() => b.pet.classList.remove('land'), 260);
  if (toSurface) {
    b.roam.x = b.pos.x;
    b.roam.dir = 1;
    b.roam.act = 'idle';
    b.roam.until = performance.now() + 700 + rand(0, 900);
    b.roam.hop = 0;
  }
  b.last = 0;
  ensureLoop(b);
}

function startJump(b) {
  cancelAnimationFrame(b.raf);
  b.raf = 0;
  const wasRoam = b.mode === 'roam';
  b.mode = 'jump';
  b.pet.classList.remove('is-off');
  applyLayer(b);
  setAct(b, 'air');
  resetPose(b);
  const from = { x: b.pos.x, y: b.pos.y, s: b.pos.s };
  const keepX = wasRoam ? from.x : null;
  const t0 = performance.now();
  const dur = reduceMotion() || !ideOn() ? 1 : JUMP_MS;
  const step = (now) => {
    b.raf = 0;
    if (b.leaving) return;
    const dest = b.dest;
    const to = dest === 'home' ? homePose(b) : surfaceTarget(b, dest, keepX);
    if (!to) {
      land(b, dest);
      return;
    }
    const k = Math.max(0, Math.min(1, (now - t0) / dur));
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    const arc = Math.sin(Math.PI * k) * Math.max(36, Math.abs(to.y - from.y) * 0.25);
    place(b, from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e - arc, from.s + (to.s - from.s) * e);
    if (k < 1) {
      b.raf = requestAnimationFrame(step);
      return;
    }
    land(b, dest);
  };
  b.raf = requestAnimationFrame(step);
}

function removeBot(b) {
  if (b.leaving) return;
  b.leaving = true;
  cancelAnimationFrame(b.raf);
  b.raf = 0;
  clearTimeout(b.happyTimer);
  clearTimeout(b.landTimer);
  b.mode = 'leave';
  b.pet.style.zIndex = NAV_Z;
  b.pet.classList.remove('is-off');
  setAct(b, 'air');
  resetPose(b);
  const from = { x: b.pos.x, y: b.pos.y, s: b.pos.s };
  const t0 = performance.now();
  const dur = reduceMotion() ? 1 : LEAVE_MS;
  const endY = window.innerHeight + SPAWN_DROP;
  const step = (now) => {
    const k = Math.max(0, Math.min(1, (now - t0) / dur));
    const y = from.y + (endY - from.y) * k * k - Math.sin(Math.PI * k) * 40;
    place(b, from.x, y, from.s);
    if (k < 1) {
      requestAnimationFrame(step);
      return;
    }
    b.pet.remove();
  };
  requestAnimationFrame(step);
}

function createBot(cfg, spawn) {
  const pet = document.createElement('div');
  pet.className = 'ide-pet is-idle is-off';
  pet.dataset.botId = cfg.id;
  pet.setAttribute('aria-hidden', 'true');
  pet.innerHTML =
    '<span class="ide-pet-lean"><span class="ide-pet-flip">' + BOT_SVG + '</span></span>' +
    '<span class="ide-pet-name"></span>';
  document.body.appendChild(pet);

  const zone = cleanZone(cfg.zone);
  const surface = pickSurface(zone);
  const b = {
    id: cfg.id,
    name: cfg.name,
    pet,
    lean: pet.querySelector('.ide-pet-lean'),
    flip: pet.querySelector('.ide-pet-flip'),
    head: pet.querySelector('.pxb-head'),
    eyes: pet.querySelector('.pxb-eyes'),
    nameEl: pet.querySelector('.ide-pet-name'),
    shape: 'classic',
    zone,
    surface,
    mode: 'home',
    dest: home.hidden ? surface : 'home',
    act: 'idle',
    raf: 0,
    last: 0,
    happyTimer: 0,
    landTimer: 0,
    leaving: false,
    pref: Math.random(),
    pos: { x: -400, y: -400, s: 1 },
    roam: {
      x: 0,
      dir: 1,
      act: 'idle',
      until: 0,
      target: 0,
      hopStart: 0,
      from: 0,
      to: 0,
      t0: 0,
      dur: 0,
      lift: 0,
      hop: 0,
    },
    tick: null,
  };
  b.tick = (now) => frame(b, now);
  b.nameEl.textContent = b.name;

  if (spawn) {
    const t = b.dest === 'home' ? homePose(b) : surfaceTarget(b, b.dest, null);
    b.mode = 'jump';
    place(b, t ? t.x : window.innerWidth / 2, window.innerHeight + SPAWN_DROP, t ? t.s : 1);
    startJump(b);
    return b;
  }

  b.mode = b.dest === 'home' ? 'home' : 'roam';
  if (b.mode === 'roam') {
    const L = layout(b.surface);
    if (L && L.segs.length) {
      b.roam.x = navXFor(L.segs, b.pref);
      place(b, b.roam.x, L.m.y, L.m.s);
    }
    b.roam.until = performance.now() + 800 + rand(0, 1500);
  }
  applyLayer(b);
  ensureLoop(b);
  return b;
}

function reconcileZone(b) {
  if (b.zone !== 'both') {
    const want = b.zone;
    b.surface = want;
    if (b.dest === 'home' || b.dest === want) return;
    b.dest = want;
    if (b.mode === 'roam') startJump(b);
    return;
  }
  if (b.dest !== 'home') b.surface = b.dest;
}

function sync(list, spawnNew) {
  const enabled = botStore.isEnabled();
  const active = enabled ? list.filter((x) => x.active) : [];
  order = active.map((x) => x.id);
  if (home) home.classList.toggle('no-bots', !active.length);
  for (const [id, b] of Array.from(bots)) {
    if (order.indexOf(id) !== -1) continue;
    bots.delete(id);
    removeBot(b);
  }
  for (const cfg of active) {
    const existing = bots.get(cfg.id);
    if (existing) {
      existing.name = cfg.name;
      existing.nameEl.textContent = cfg.name;
      applyColor(existing, cfg.color);
      applyShape(existing, cfg.shape);
      const zone = cleanZone(cfg.zone);
      if (existing.zone !== zone) {
        existing.zone = zone;
        reconcileZone(existing);
      }
      continue;
    }
    const created = createBot(cfg, spawnNew);
    applyColor(created, cfg.color);
    applyShape(created, cfg.shape);
    bots.set(cfg.id, created);
  }
}

function onBotsChanged(list) {
  sync(list, true);
}

function retarget() {
  bots.forEach((b) => {
    const want = home.hidden ? surfaceFor(b) : 'home';
    if (want === b.dest) return;
    b.dest = want;
    startJump(b);
  });
}

function updateLook() {
  lookRaf = 0;
  bots.forEach((b) => {
    if (b.mode !== 'home' || b.pet.classList.contains('is-off')) return;
    const r = b.pet.getBoundingClientRect();
    setLook(b, lookAt(px - (r.left + r.width / 2), py - (r.top + r.height / 2)));
  });
}

function onPointer(e) {
  px = e.clientX;
  py = e.clientY;
  if (!lookRaf) lookRaf = requestAnimationFrame(updateLook);
}

function cheer(b) {
  b.pet.classList.add('happy');
  clearTimeout(b.happyTimer);
  b.happyTimer = setTimeout(() => b.pet.classList.remove('happy'), 900);
  const r = b.roam;
  if (b.mode === 'roam' && r.act !== 'hop' && r.act !== 'leap') {
    r.act = 'hop';
    r.hopStart = performance.now();
    setAct(b, 'idle');
    setFace(b, r.dir, false);
    setEyes(b, 0);
  }
}

function onClick(e) {
  if (!ideOn()) return;
  for (const b of bots.values()) {
    if (b.mode === 'jump' || b.pet.classList.contains('is-off')) continue;
    const r = b.pet.getBoundingClientRect();
    const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (!inside) continue;
    cheer(b);
    break;
  }
}

function makeGear() {
  const btn = document.createElement('button');
  btn.id = 'ideBotsBtn';
  btn.type = 'button';
  btn.className = 'view-mode-btn ide-bots-btn';
  btn.title = 'Bots: add, rename, recolor, move, deactivate or remove welcome bots';
  btn.setAttribute('aria-label', 'Welcome bot settings');
  btn.innerHTML = GEAR_SVG;
  btn.addEventListener('click', () => botStore.openModal(onBotsChanged));
  return btn;
}

function addGears() {
  if (document.getElementById('ideBotsBtn')) return;
  const btn = makeGear();
  const ideBtn = document.getElementById('ideModeBtn');
  if (ideBtn && ideBtn.parentNode) {
    ideBtn.parentNode.insertBefore(btn, ideBtn);
    return;
  }
  const right = document.querySelector('.navbar-row--primary .navbar-section.right');
  if (right) right.appendChild(btn);
}

export function openSettings() {
  botStore.openModal(onBotsChanged);
}

export function mount(root) {
  const homeEl = root && root.querySelector('.ide-welcome-home');
  if (!homeEl || mounted || homeEl.querySelector('.ide-pxslot')) return;
  mounted = true;
  injectCss();
  home = homeEl;
  home.classList.add('ide-pxw');

  slot = document.createElement('div');
  slot.className = 'ide-pxslot';
  slot.setAttribute('aria-hidden', 'true');
  home.insertBefore(slot, home.firstChild);

  addGears();
  sync(botStore.loadBots(), false);

  const homeObserver = new MutationObserver(retarget);
  homeObserver.observe(home, { attributes: true, attributeFilter: ['hidden'] });

  const bodyObserver = new MutationObserver(() => {
    bots.forEach((b) => {
      b.last = 0;
      ensureLoop(b);
    });
  });
  bodyObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  window.addEventListener('pointermove', onPointer, { capture: true, passive: true });
  document.documentElement.addEventListener('pointerleave', () => {
    bots.forEach((b) => {
      if (b.mode === 'home') setLook(b, lookAt(0, 0));
    });
  });
  document.addEventListener('click', onClick, true);
}