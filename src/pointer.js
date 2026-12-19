// Delivers the remote's cursor to the page: hover, clicks and focus.
// Runs in every frame. When the cursor is over a frame, the event is passed
// down to Brewser's copy inside that frame with frame-relative coordinates.

import { state as blocker, isClickCatcher, removeCatcher } from './blocker';
import { send, on, fromParent, isTop } from './messaging';

var hoverEl = null;

function isFrame(el) {
  return el && (el.nodeName === 'IFRAME' || el.nodeName === 'FRAME');
}

function frameOffset(frame) {
  var r = frame.getBoundingClientRect();
  var cs = window.getComputedStyle(frame);
  return {
    x: r.left + frame.clientLeft + (parseFloat(cs.paddingLeft) || 0),
    y: r.top + frame.clientTop + (parseFloat(cs.paddingTop) || 0)
  };
}

export function isEditable(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.isContentEditable) return true;
  if (el.nodeName === 'TEXTAREA') return !el.readOnly && !el.disabled;
  if (el.nodeName !== 'INPUT') return false;
  var t = (el.type || 'text').toLowerCase();
  var textual = ['text', 'search', 'email', 'url', 'tel', 'password', 'number'];
  return textual.indexOf(t) !== -1 && !el.readOnly && !el.disabled;
}

function mouse(type, el, x, y, related) {
  var ev;
  try {
    ev = new MouseEvent(type, {
      bubbles: type !== 'mouseenter' && type !== 'mouseleave',
      cancelable: true,
      view: window,
      detail: type === 'click' ? 1 : 0,
      clientX: x,
      clientY: y,
      screenX: x,
      screenY: y,
      button: 0,
      buttons: type === 'mousedown' ? 1 : 0,
      relatedTarget: related || null
    });
  } catch (e) {
    ev = document.createEvent('MouseEvents');
    ev.initMouseEvent(type, true, true, window, 1, x, y, x, y, false, false, false, false, 0, related || null);
  }
  el.dispatchEvent(ev);
}

function pointer(type, el, x, y) {
  if (typeof window.PointerEvent !== 'function') return;
  try {
    el.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        view: window,
        clientX: x,
        clientY: y,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        button: 0,
        buttons: type === 'pointerdown' ? 1 : 0
      })
    );
  } catch (e) {
    // ignore
  }
}

// The element under (x, y), after removing any invisible click catchers.
function targetAt(x, y) {
  var el = document.elementFromPoint(x, y);
  for (var i = 0; i < 4 && el && blocker.on; i++) {
    var catcher = isClickCatcher(el);
    if (!catcher) break;
    removeCatcher(catcher);
    el = document.elementFromPoint(x, y);
  }
  return el;
}

export function clickAt(x, y) {
  var el = targetAt(x, y);
  if (!el) return;
  var active = document.activeElement;
  if (active && active !== el && active !== document.body && !active.contains(el)) {
    try {
      active.blur();
    } catch (e) {
      // ignore
    }
  }
  if (isFrame(el)) {
    var o = frameOffset(el);
    send(el.contentWindow, 'click', { x: x - o.x, y: y - o.y });
    return;
  }
  blocker.userClick = true;
  try {
    pointer('pointerdown', el, x, y);
    mouse('mousedown', el, x, y);
    if (isEditable(el)) el.focus();
    pointer('pointerup', el, x, y);
    mouse('mouseup', el, x, y);
    mouse('click', el, x, y);
  } finally {
    blocker.userClick = false;
  }
  // Text fields open the TV keyboard when focused. The page may have moved
  // focus elsewhere during the click, so focus again if still sensible.
  if (isEditable(el) && document.activeElement !== el) el.focus();
}

export function hoverAt(x, y) {
  var el = document.elementFromPoint(x, y);
  if (!el) return;
  if (isFrame(el)) {
    var o = frameOffset(el);
    send(el.contentWindow, 'move', { x: x - o.x, y: y - o.y });
  }
  if (el !== hoverEl) {
    if (hoverEl) mouse('mouseout', hoverEl, x, y, el);
    mouse('mouseover', el, x, y, hoverEl);
    hoverEl = el;
  }
  pointer('pointermove', el, x, y);
  mouse('mousemove', el, x, y);
}

export function init() {
  if (isTop) return;
  on('click', function (d, source) {
    if (fromParent(source) && d) clickAt(d.x, d.y);
  });
  on('move', function (d, source) {
    if (fromParent(source) && d) hoverAt(d.x, d.y);
  });
}
