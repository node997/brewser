// The remote-controlled cursor (top frame only).
//
// Arrow keys move it; holding speeds it up. Movement is time-based and drawn
// with a GPU transform, so it stays smooth on slow TVs. Pushing against an
// edge scrolls whatever is under the cursor; pushing up against the top of a
// page that can't scroll further opens the menu.

import { els } from './ui';
import { clickAt, hoverAt } from './pointer';

var DIRS = { L: [-1, 0], R: [1, 0], U: [0, -1], D: [0, 1] };
var FIRST_STEP = 12; // px at 1080p, for precise taps
var SLOW = 0.35; // px per ms at 1080p, right after the first step
var FAST = 1.8; // px per ms at 1080p, after holding about a second
var RAMP_DELAY = 150;
var RAMP_TIME = 900;
var IDLE_HIDE_MS = 6000;
var TOP_PUSH_MENU_MS = 500;

var x = 0;
var y = 0;
var held = {};
var raf = 0;
var last = 0;
var idleTimer = 0;
var hoverTimer = 0;
var topPush = 0;
var scrollCache = { t: 0, axis: '', dir: 0, el: null };
var hidden = false;
var onTopPush = null;

function now() {
  return window.performance && performance.now ? performance.now() : Date.now();
}

function scale() {
  return (window.innerHeight || 1080) / 1080;
}

function hotspot() {
  var size = 0.034 * (window.innerHeight || 1080);
  return { x: (4 / 24) * size, y: (2.5 / 24) * size };
}

function render() {
  var h = hotspot();
  var t = 'translate3d(' + Math.round(x - h.x) + 'px,' + Math.round(y - h.y) + 'px,0)';
  els.cursor.style.webkitTransform = t;
  els.cursor.style.transform = t;
}

function setClass() {
  els.cursor.className = 'cursor' + (hidden ? ' hidden' : '');
}

export function wake() {
  if (hidden) return;
  setClass();
  clearTimeout(idleTimer);
  idleTimer = setTimeout(function () {
    els.cursor.className = 'cursor idle';
  }, IDLE_HIDE_MS);
}

export function setHidden(value) {
  hidden = !!value;
  if (hidden) releaseAll();
  setClass();
  if (!hidden) wake();
}

export function position() {
  return { x: x, y: y };
}

export function moveTo(nx, ny) {
  x = clamp(nx, 0, window.innerWidth - 1);
  y = clamp(ny, 0, window.innerHeight - 1);
  render();
  scheduleHover();
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function scheduleHover() {
  if (hoverTimer) return;
  hoverTimer = setTimeout(function () {
    hoverTimer = 0;
    try {
      hoverAt(x, y);
    } catch (e) {
      // ignore
    }
  }, 100);
}

// ------------------------------------------------------------- scrolling

function docScroller() {
  return document.scrollingElement || document.documentElement || document.body;
}

function canScroll(el, axis, dir) {
  if (el === docScroller()) {
    if (axis === 'y') {
      var top = window.pageYOffset;
      return dir < 0 ? top > 0 : top + window.innerHeight < el.scrollHeight - 1;
    }
    var left = window.pageXOffset;
    return dir < 0 ? left > 0 : left + window.innerWidth < el.scrollWidth - 1;
  }
  if (axis === 'y') {
    return dir < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1;
  }
  return dir < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
}

function isScroller(el, axis) {
  var cs = window.getComputedStyle(el);
  var o = axis === 'y' ? cs.overflowY : cs.overflowX;
  if (o !== 'auto' && o !== 'scroll') return false;
  return axis === 'y' ? el.scrollHeight > el.clientHeight + 1 : el.scrollWidth > el.clientWidth + 1;
}

// The nearest thing under the cursor that can scroll that way, or null.
function scrollTarget(axis, dir) {
  var t = now();
  if (scrollCache.axis === axis && scrollCache.dir === dir && t - scrollCache.t < 250) return scrollCache.el;
  var px = clamp(x, 1, window.innerWidth - 2);
  var py = clamp(y, 1, window.innerHeight - 2);
  var el = document.elementFromPoint(px, py);
  var found = null;
  while (el && el.nodeType === 1 && el !== document.body && el !== document.documentElement) {
    if (isScroller(el, axis) && canScroll(el, axis, dir)) {
      found = el;
      break;
    }
    el = el.parentElement;
  }
  if (!found) {
    var doc = docScroller();
    if (doc && canScroll(doc, axis, dir)) found = doc;
  }
  scrollCache = { t: t, axis: axis, dir: dir, el: found };
  return found;
}

function scrollBy(el, axis, amount) {
  if (el === docScroller()) {
    if (axis === 'y') window.scrollBy(0, amount);
    else window.scrollBy(amount, 0);
  } else if (axis === 'y') el.scrollTop += amount;
  else el.scrollLeft += amount;
}

// Scrolls a screenful at the cursor (CH up / CH down).
export function scrollPage(dir) {
  var el = scrollTarget('y', dir);
  if (el) scrollBy(el, 'y', dir * Math.round(window.innerHeight * 0.85));
}

// ------------------------------------------------------------- movement

function speed(hold) {
  if (hold < RAMP_DELAY) return 0;
  var k = Math.min(1, (hold - RAMP_DELAY) / RAMP_TIME);
  return (SLOW + (FAST - SLOW) * k * k) * scale();
}

function releaseAll() {
  held = {};
  topPush = 0;
}

export function press(dir) {
  var t = now();
  var h = held[dir];
  if (h) {
    // TV auto-repeat while the key is held.
    h.seen = t;
    h.repeats = true;
    return;
  }
  held[dir] = { start: t, seen: t, repeats: false };
  if (hidden) return;
  wake();
  var d = DIRS[dir];
  var step = FIRST_STEP * scale();
  edgeOrMove(d[0] * step, d[1] * step, 16);
  loop();
}

export function release(dir) {
  delete held[dir];
  if (dir === 'U') topPush = 0;
}

function loop() {
  if (raf) return;
  last = now();
  raf = window.requestAnimationFrame(frame);
}

function frame() {
  raf = 0;
  var t = now();
  var dt = Math.min(50, t - last);
  last = t;
  var dx = 0;
  var dy = 0;
  var any = false;
  for (var dir in held) {
    var h = held[dir];
    // Missed key-up: the TV stopped repeating, so the key was let go.
    if (h.repeats && t - h.seen > 400) {
      release(dir);
      continue;
    }
    any = true;
    var v = speed(t - h.start) * dt;
    dx += DIRS[dir][0] * v;
    dy += DIRS[dir][1] * v;
  }
  if (!any) return;
  if (dx || dy) {
    wake();
    edgeOrMove(dx, dy, dt);
  }
  raf = window.requestAnimationFrame(frame);
}

function edgeOrMove(dx, dy, dt) {
  var w = window.innerWidth - 1;
  var h = window.innerHeight - 1;
  var nx = x + dx;
  var ny = y + dy;
  var overX = nx < 0 ? nx : nx > w ? nx - w : 0;
  var overY = ny < 0 ? ny : ny > h ? ny - h : 0;
  moveTo(nx, ny);

  if (overY) {
    var dirY = overY < 0 ? -1 : 1;
    var ty = scrollTarget('y', dirY);
    if (ty) {
      scrollBy(ty, 'y', Math.round(overY * 1.5));
      topPush = 0;
    } else if (dirY < 0 && held.U) {
      topPush += dt;
      if (topPush >= TOP_PUSH_MENU_MS && onTopPush) {
        releaseAll();
        onTopPush();
      }
    }
  } else {
    topPush = 0;
  }
  if (overX) {
    var tx = scrollTarget('x', overX < 0 ? -1 : 1);
    if (tx) scrollBy(tx, 'x', Math.round(overX * 1.5));
  }
}

export function click() {
  if (hidden) return;
  wake();
  els.cursor.className = 'cursor';
  // Restart the click ring animation.
  void els.cursor.offsetWidth;
  els.cursor.className = 'cursor press';
  clickAt(x, y);
}

export function init(topPushHandler) {
  onTopPush = topPushHandler;
  x = Math.round(window.innerWidth / 2);
  y = Math.round(window.innerHeight / 2);
  render();
  wake();
  window.addEventListener('resize', function () {
    moveTo(x, y);
  });
  window.addEventListener('blur', releaseAll);
}
