const INTERVAL_MS = 12000;
const FIRST_DELAY_MS = 1200;
const SHOW_MS = 6000;
const CSS_ID = 'ideChatHeadBubbleCss';
const NAME = 'Eric';

const LOOP = [
  'Fun fact: the first computer bug was a real moth found in a relay in 1947.',
  'Fun fact: honey never spoils. Jars found in ancient tombs are still edible.',
  'Fun fact: octopuses have three hearts and blue blood.',
  'Fun fact: bananas are berries, but strawberries are not.',
  'Fun fact: a day on Venus is longer than a year on Venus.',
  'Fun fact: the first website is still online at info.cern.ch.',
  'Fun fact: wombat droppings are cube shaped.',
  'Fun fact: sharks are older than trees.',
  'Fun fact: a group of flamingos is called a flamboyance.',
  'Fun fact: the Eiffel Tower can grow about 15 cm taller in summer heat.',
  'Fun fact: the Philippines is made up of more than 7,000 islands.',
  'Fun fact: lightning can be several times hotter than the surface of the Sun.',
  'Trivia: the capital of Australia is Canberra, not Sydney.',
  'Trivia: the bat is the only mammal capable of true flight.',
  'Trivia: Mount Apo, at about 2,954 m, is the highest peak in the Philippines.',
  'Trivia: the Pacific is the largest and deepest ocean on Earth.',
  'Trivia: Antarctica is the largest desert in the world.',
  'Trivia: the Nile and the Amazon are the two longest rivers on Earth.',
  'Trivia: Jose Rizal wrote the novel Noli Me Tangere in 1887.',
  'Trivia: the Great Barrier Reef is the largest coral reef system in the world.',
  'Knowledge: light from the Sun takes about 8 minutes to reach Earth.',
  'Knowledge: an adult human body has 206 bones.',
  'Knowledge: water boils at a lower temperature at high altitude.',
  'Knowledge: diamonds form from carbon under extreme heat and pressure.',
  'Knowledge: photosynthesis turns sunlight, water and carbon dioxide into sugar and oxygen.',
  'Knowledge: the Rule of 72 estimates how long money takes to double: 72 divided by the interest rate.',
  'Knowledge: the Pomodoro technique uses 25 minutes of focus followed by a 5 minute break.',
  'Knowledge: Ada Lovelace is widely credited as the first computer programmer.',
  'Knowledge: JavaScript was created by Brendan Eich in just 10 days in 1995.',
  'Knowledge: Git was created by Linus Torvalds in 2005.',
  'Knowledge: HTTP status 404 means not found, and 418 means I am a teapot.',
  'Knowledge: binary is base 2, so every value is built from only 0 and 1.',
  'Knowledge: Wi-Fi uses radio waves, usually in the 2.4 GHz and 5 GHz bands.',
  'Tip: commit small and commit often, your future self will be grateful.',
  'Tip: read the error message first, it is usually trying to help.',
  'Tip: a short break and some water can fix more bugs than another hour of staring.',
  'Tip: name things clearly, good names remove the need for most comments.',
  'Tip: save your work often, and keep a backup of anything important.',
  'Joke: why do programmers prefer dark mode? Because light attracts bugs.',
  'Joke: there are 10 types of people, those who understand binary and those who do not.',
  'Joke: a SQL query walks into a bar, sees two tables and asks, can I join you?',
  'Joke: why did the developer go broke? He used up all his cache.',
  'Joke: it works on my machine, so we will ship the machine.',
  'Joke: why do Java developers wear glasses? Because they do not C#.',
  'Joke: a programmer was told to wait for the light to turn green, so he stayed for the update.',
  'Keep up the excellent work, ' + NAME + '.',
  'Steady progress beats perfect plans, ' + NAME + '.',
];

let el = null;
let startTimer = 0;
let intervalTimer = 0;
let hideTimer = 0;
let raf = 0;
let introIndex = 0;
let loopIndex = 0;
let order = [];

function greeting() {
  const h = new Date().getHours();
  let part = 'Good evening';
  if (h < 12) part = 'Good morning';
  else if (h < 18) part = 'Good afternoon';
  return part + ', ' + NAME + '.';
}

function introLines() {
  return [
    greeting(),
    'Welcome back, ' + NAME + '. I hope you have a productive session.',
  ];
}

function shuffled(list) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function ensureCss() {
  if (document.getElementById(CSS_ID)) return;
  const link = document.createElement('link');
  link.id = CSS_ID;
  link.rel = 'stylesheet';
  link.href = './styles/ide-chat-head-bubbles.css';
  document.head.appendChild(link);
}

function ensureEl() {
  if (el) return el;
  el = document.createElement('div');
  el.id = 'ideHdBubble';
  el.className = 'ide-hd-bubble';
  el.hidden = true;
  document.body.appendChild(el);
  return el;
}

function nextMessage() {
  const intro = introLines();
  if (introIndex < intro.length) {
    const m = intro[introIndex];
    introIndex += 1;
    return m;
  }
  if (!order.length) order = shuffled(LOOP);
  const m = order[loopIndex % order.length];
  loopIndex += 1;
  return m;
}

export function createBubbles(opts) {
  function btnVisible() {
    const btn = opts.getBtn();
    if (!btn || !btn.isConnected) return false;
    return window.getComputedStyle(btn).display !== 'none';
  }

  function place() {
    const btn = opts.getBtn();
    if (!el || el.hidden || !btn) return;
    const r = btn.getBoundingClientRect();
    const w = el.offsetWidth || 200;
    const h = el.offsetHeight || 40;
    const left = Math.min(Math.max(8, r.right - w), Math.max(8, window.innerWidth - w - 8));
    const roomAbove = r.top - h - 14;
    const below = roomAbove < 8;
    el.classList.toggle('below', below);
    el.style.left = left + 'px';
    el.style.top = (below ? r.bottom + 12 : r.top - h - 12) + 'px';
    const tail = Math.min(Math.max(14, r.left + r.width / 2 - left), Math.max(14, w - 14));
    el.style.setProperty('--tail-x', tail + 'px');
  }

  function loop() {
    place();
    raf = requestAnimationFrame(loop);
  }

  function hide() {
    clearTimeout(hideTimer);
    cancelAnimationFrame(raf);
    raf = 0;
    if (el) {
      el.classList.remove('show');
      el.hidden = true;
    }
  }

  function show() {
    if (opts.isBlocked() || !btnVisible()) {
      hide();
      return;
    }
    ensureEl();
    clearTimeout(hideTimer);
    el.textContent = nextMessage();
    el.hidden = false;
    el.classList.remove('show');
    place();
    void el.offsetWidth;
    el.classList.add('show');
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
    hideTimer = setTimeout(hide, SHOW_MS);
  }

  function stop() {
    clearTimeout(startTimer);
    clearInterval(intervalTimer);
    hide();
  }

  function start() {
    ensureCss();
    stop();
    order = shuffled(LOOP);
    startTimer = setTimeout(show, FIRST_DELAY_MS);
    intervalTimer = setInterval(show, INTERVAL_MS);
  }

  return { start, stop, hide };
}