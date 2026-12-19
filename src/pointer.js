// Delivers the remote's cursor to the page: hover, clicks and focus.
// Runs in every frame. When the cursor is over a frame, the event is passed
// down to Brewser's copy inside that frame with frame-relative coordinates.

import { state as blocker, isClickCatcher, removeCatcher } from './blocker';
import { send, sendUp, on, fromParent, isTop } from './messaging';

var hoverEl = null;
var pending = null; // a click passed to a frame, waiting for its answer
var onMissed = null;
var ANSWER_MS = 1500;
var RETRIES = 3;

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

// Did an element leave the screen (removed, hidden, or made click-through)?
function gone(el) {
  var de = document.documentElement;
  if (!de || !de.contains(el)) return true;
  if (!el.getClientRects().length) return true;
  var cs = window.getComputedStyle(el);
  if (cs.visibility === 'hidden' || cs.pointerEvents === 'none') return true;
  for (var n = el; n && n.nodeType === 1; n = n.parentElement) {
    if (parseFloat(window.getComputedStyle(n).opacity) === 0) return true;
  }
  return false;
}

function hostOfFrame(frame) {
  var m = /^https?:\/\/([^/:?#]+)/i.exec(frame.src || '');
  return m ? m[1] : 'a frame';
}

// Passes a click into a frame. Brewser's copy in there answers; if nothing
// answers, Brewser can't reach inside that frame and says so.
function clickFrame(frame, x, y) {
  var o = frameOffset(frame);
  if (pending) clearTimeout(pending.timer);
  pending = {
    win: frame.contentWindow,
    timer: setTimeout(function () {
      pending = null;
      // A frame that has Brewser but is busy answers late; only a frame
      // Brewser never heard from can't be reached.
      if (!frame.__brewserHello) missed(hostOfFrame(frame));
    }, ANSWER_MS)
  };
  send(frame.contentWindow, 'click', { x: x - o.x, y: y - o.y });
}

function missed(host) {
  if (isTop) {
    if (onMissed) onMissed(host);
  } else {
    sendUp('missed', host);
  }
}

// Called (top frame) when a click could not be delivered inside a frame.
export function onClickMissed(fn) {
  onMissed = fn;
}

export function clickAt(x, y, round) {
  round = round || 0;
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
    clickFrame(el, x, y);
    return;
  }
  var adHits = blocker.adHits;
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

  // An ad caught the click (it tried to open a popup, or was an ad link) and
  // then got out of the way, as "first click opens an ad" layers and fake
  // play buttons do: click again, so the press reaches what is underneath.
  if (blocker.adHits !== adHits && round < RETRIES) {
    setTimeout(function () {
      if (gone(el)) clickAt(x, y, round + 1);
    }, 60);
  }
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
  on('clicked', function (d, source) {
    if (pending && pending.win === source) {
      clearTimeout(pending.timer);
      pending = null;
    }
  });
  on('missed', function (host) {
    missed(host);
  });
  if (isTop) return;
  on('click', function (d, source) {
    if (!fromParent(source) || !d) return;
    send(source, 'clicked');
    clickAt(d.x, d.y);
  });
  on('move', function (d, source) {
    if (fromParent(source) && d) hoverAt(d.x, d.y);
  });
}
