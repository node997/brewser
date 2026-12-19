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
// Remotes differ in how they report a held button:
// - most repeat the key-down and send one key-up at the end;
// - some send quick press/release pairs, so a press this soon after a
//   release carries on the same hold;
// - some lose the key-up, so a key that neither repeats nor is released
//   for this long is taken as let go.
var CONTINUE_MS = 200;
var CATCH_UP_AFTER = 300;
var LOST_KEYUP_MS = 1500;
var GLIDE_MS = 70;

var x = 0;
var y = 0;
var held = {};
var pendX = 0;
var pendY = 0;
var raf = 0;
var last = 0;
var idleTimer = 0;
var hoverTimer = 0;
var topPush = 0;
var scrollCache = { t: 0, axis: '', dir: 0, el: null };
var hidden = false;
var placed = false;
var onTopPush = null;

function now() {
  return window.performance && performance.now ? performance.now() : Date.now();
}

// The part of the page you can actually see, in the coordinates fixed
// elements and clicks use. On some TVs this is smaller than the window.
function view() {
  var vv = window.visualViewport;
  if (vv && vv.width > 0 && vv.height > 0) {
    return { l: vv.offsetLeft || 0, t: vv.offsetTop || 0, w: vv.width, h: vv.height };
  }
  var de = document.documentElement;
  return {
    l: 0,
    t: 0,
    w: window.innerWidth || (de && de.clientWidth) || 0,
    h: window.innerHeight || (de && de.clientHeight) || 0
  };
}

function scale() {
  return (view().h || 1080) / 1080;
}

// The arrow's tip, measured on the drawn cursor (once; again on resize).
var size = 0;

function hotspot() {
  if (!size) size = els.cursor.offsetHeight;
  var s = size || 0.04 * (view().h || 1080);
  return { x: (4 / 24) * s, y: (2.5 / 24) * s };
}

// Plain left/top: no 3D transforms or layers that a TV could fail to draw.
function render() {
  var h = hotspot();
  els.cursor.style.left = Math.round(x - h.x) + 'px';
  els.cursor.style.top = Math.round(y - h.y) + 'px';
}

// Puts the cursor in the middle of the screen once the screen has a size.
function place() {
  var v = view();
  if (!v.w || !v.h) return false;
  placed = true;
  x = Math.round(v.l + v.w / 2);
  y = Math.round(v.t + v.h / 2);
  render();
  return true;
}

// For the menu's check line: where the cursor is and what the TV reports.
export function describe() {
  var v = view();
  var r = els.cursor.getBoundingClientRect();
  var dpr = window.devicePixelRatio || 1;
  return (
    'cursor ' + Math.round(x) + ',' + Math.round(y) +
    ' drawn ' + Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) +
    (els.cursor.className !== 'cursor' ? ' (' + els.cursor.className.replace('cursor ', '') + ')' : '') +
    ' \u00b7 view ' + Math.round(v.w) + 'x' + Math.round(v.h) +
    (v.l || v.t ? '+' + Math.round(v.l) + '+' + Math.round(v.t) : '') +
    ' \u00b7 window ' + window.innerWidth + 'x' + window.innerHeight +
    ' \u00b7 dpr ' + Math.round(dpr * 100) / 100
  );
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
  var v = view();
  placed = true;
  x = clamp(nx, v.l, v.l + v.w - 1);
  y = clamp(ny, v.t, v.t + v.h - 1);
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
  if (el) scrollBy(el, 'y', dir * Math.round((view().h || window.innerHeight) * 0.85));
}

// ------------------------------------------------------------- movement

function speed(hold) {
  if (hold < RAMP_DELAY) return 0;
  var k = Math.min(1, (hold - RAMP_DELAY) / RAMP_TIME);
  return (SLOW + (FAST - SLOW) * k * k) * scale();
}

function releaseAll() {
  held = {};
  pendX = 0;
  pendY = 0;
  topPush = 0;
}

function drop(dir) {
  delete held[dir];
  if (dir === 'U') topPush = 0;
}

export function press(dir) {
  var t = now();
  var h = held[dir];
  if (h && !h.up) {
    // TV auto-repeat while the key is held.
    h.seen = t;
    h.repeats = true;
    return;
  }
  var d = DIRS[dir];
  var step = FIRST_STEP * scale();
  if (h && t - h.up < CONTINUE_MS) {
    // Press/release pairs: the same hold goes on, at its current speed,
    // making up for the time since the release.
    var hold = t - h.start;
    var dist = hold < CATCH_UP_AFTER ? step : Math.max(step, speed(hold) * Math.min(t - h.up, CONTINUE_MS));
    h.up = 0;
    h.seen = t;
    if (hidden) return;
    wake();
    pendX += d[0] * dist;
    pendY += d[1] * dist;
    loop();
    return;
  }
  drop(dir);
  held[dir] = { start: t, seen: t, repeats: false, up: 0 };
  if (hidden) return;
  if (!placed) place();
  wake();
  edgeOrMove(d[0] * step, d[1] * step, 16);
  loop();
}

export function release(dir) {
  var h = held[dir];
  if (h && !h.up) h.up = Math.max(1, now());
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
    if (h.up) {
      // Released: wait a moment in case it was one of a press/release pair.
      if (t - h.up >= CONTINUE_MS) drop(dir);
      else any = true;
      continue;
    }
    // Missed key-up: the TV stopped repeating, or never repeated.
    if (t - h.seen > (h.repeats ? 400 : LOST_KEYUP_MS)) {
      drop(dir);
      continue;
    }
    any = true;
    var v = speed(t - h.start) * dt;
    dx += DIRS[dir][0] * v;
    dy += DIRS[dir][1] * v;
  }
  if (pendX || pendY) {
    // Glide over a made-up distance instead of jumping.
    var f = Math.min(1, dt / GLIDE_MS);
    var gx = pendX * f;
    var gy = pendY * f;
    if (Math.abs(pendX - gx) < 0.5 && Math.abs(pendY - gy) < 0.5) {
      gx = pendX;
      gy = pendY;
    }
    pendX -= gx;
    pendY -= gy;
    dx += gx;
    dy += gy;
    any = true;
  }
  if (!any) return;
  if (dx || dy) {
    wake();
    edgeOrMove(dx, dy, dt);
  }
  raf = window.requestAnimationFrame(frame);
}

function edgeOrMove(dx, dy, dt) {
  var v = view();
  var x0 = v.l;
  var y0 = v.t;
  var x1 = v.l + v.w - 1;
  var y1 = v.t + v.h - 1;
  var nx = x + dx;
  var ny = y + dy;
  var overX = nx < x0 ? nx - x0 : nx > x1 ? nx - x1 : 0;
  var overY = ny < y0 ? ny - y0 : ny > y1 ? ny - y1 : 0;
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
  if (!placed) place();
  wake();
  els.cursor.className = 'cursor';
  // Restart the click ring animation.
  void els.cursor.offsetWidth;
  els.cursor.className = 'cursor press';
  clickAt(x, y);
}

export function init(topPushHandler) {
  onTopPush = topPushHandler;
  // Brewser can start before the page has a size; then the first button
  // press (or resize) places the cursor.
  place();
  wake();
  var onResize = function () {
    size = 0;
    if (placed) moveTo(x, y);
    else place();
  };
  window.addEventListener('resize', onResize);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
  window.addEventListener('blur', releaseAll);
}
