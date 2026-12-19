// The ad blocker. Runs in the page and in every frame inside it.
//
// - Scripts, frames and images from listed ad servers are neutralised before
//   they load (DOM insertion hooks) or before they run (MutationObserver,
//   which sees parser-inserted scripts before the parser executes them).
// - fetch / XHR / sendBeacon to ad servers fail quietly.
// - window.open is replaced: pages cannot open popups or new windows.
// - Links meant for a new window open in the same screen when you clicked
//   them, and are dropped when a script clicked them or they lead to ads.
// - Invisible full-screen layers that catch clicks are detected and hidden.

import { isAdHost, isAdUrl, hostOf, sameSite } from './blocklist';
import { isTop, send, sendUp, on, fromParent, frameFor } from './messaging';
import { prepare as prepareFrames, prepareAll as prepareAllFrames } from './frames';
import * as tvfix from './compat/scripts';

export var state = {
  on: true,
  blocked: 0,
  userClick: false, // true while Brewser itself is delivering a remote click
  adHits: 0 // popups and ad links stopped during Brewser's clicks
};

var onBlockedHook = null;
var styleEl = null;

var COSMETIC_CSS =
  'ins.adsbygoogle,.adsbygoogle,[id^="google_ads_iframe"],[id^="div-gpt-ad"],' +
  'iframe[src*="googlesyndication.com"],iframe[src*="doubleclick.net"],' +
  'iframe[src*="adnxs.com"],iframe[src*="amazon-adsystem.com"],' +
  'a[href*="doubleclick.net/"],div[id^="taboola-"],div[id^="outbrain_widget"],' +
  '.OUTBRAIN,.trc_related_container' +
  '{display:none!important}' +
  '.__brewser_hidden{display:none!important;pointer-events:none!important}';

var SRC_ATTR = { SCRIPT: 'src', IFRAME: 'src', FRAME: 'src', IMG: 'src', EMBED: 'src', OBJECT: 'data' };
var SUSPECT_SELECTOR = 'script[src],iframe[src],frame[src],img[src],embed[src],object[data]';

export function onBlocked(fn) {
  onBlockedHook = fn;
}

function noteBlocked(kind) {
  state.blocked++;
  if (state.userClick && (kind === 'popup' || kind === 'link')) state.adHits++;
  if (isTop) {
    if (onBlockedHook) onBlockedHook(kind);
  } else {
    sendUp('blocked', kind);
  }
}

// ---------------------------------------------------------------- elements

function isAdElement(el) {
  var attr = SRC_ATTR[el.nodeName];
  if (!attr) return false;
  var url = el.getAttribute(attr);
  return !!url && isAdUrl(url);
}

function fireError(el) {
  setTimeout(function () {
    try {
      el.dispatchEvent(new Event('error'));
    } catch (e) {
      // ignore
    }
  }, 0);
}

// Make an element harmless. Works before or after it is in the document.
function neutralise(el) {
  var name = el.nodeName;
  noteBlocked(name.toLowerCase());
  if (name === 'SCRIPT') {
    el.type = 'javascript/blocked';
    el.removeAttribute('src');
    fireError(el);
  } else if (name === 'IFRAME' || name === 'FRAME') {
    el.removeAttribute('src');
    if (el.parentNode) el.src = 'about:blank';
  } else if (name === 'IMG') {
    el.removeAttribute('srcset');
    el.removeAttribute('src');
  } else {
    el.removeAttribute(SRC_ATTR[name]);
  }
  el.className += ' __brewser_hidden';
}

function scrub(root) {
  if (!root.querySelectorAll || !root.firstElementChild) return;
  var list = root.querySelectorAll(SUSPECT_SELECTOR);
  for (var i = 0; i < list.length; i++) {
    if (isAdElement(list[i])) neutralise(list[i]);
  }
}

function checkNode(node) {
  if (!node || !state.on) return;
  if (node.nodeType === 1) {
    if (SRC_ATTR[node.nodeName]) {
      if (isAdElement(node)) neutralise(node);
    } else {
      scrub(node);
    }
  } else if (node.nodeType === 11) {
    scrub(node);
  }
}

function wrapInsert(proto, name, argIndex) {
  var orig = proto && proto[name];
  if (typeof orig !== 'function') return;
  proto[name] = function () {
    var from = argIndex < 0 ? 0 : argIndex;
    var to = argIndex < 0 ? arguments.length : argIndex + 1;
    for (var i = from; i < to; i++) {
      if (state.on) checkNode(arguments[i]);
      prepareFrames(arguments[i]);
      tvfix.inserting(arguments[i]);
    }
    return orig.apply(this, arguments);
  };
}

function wrapSrcSetter(ctor, prop) {
  if (!ctor) return;
  var d = Object.getOwnPropertyDescriptor(ctor.prototype, prop);
  if (!d || !d.set || !d.configurable) return;
  Object.defineProperty(ctor.prototype, prop, {
    configurable: true,
    enumerable: d.enumerable,
    get: d.get,
    set: function (v) {
      if (this.nodeName === 'SCRIPT') tvfix.settingSrc(this, v);
      if (state.on && isAdUrl(v)) {
        noteBlocked(this.nodeName.toLowerCase());
        if (this.nodeName === 'SCRIPT') {
          this.type = 'javascript/blocked';
          fireError(this);
        }
        return;
      }
      d.set.call(this, v);
    }
  });
}

// Scripts the HTML parser added, in order, for the TV fix.
function parsedScripts(n) {
  if (!tvfix.isActive()) return;
  if (n.nodeName === 'SCRIPT') {
    tvfix.parsed(n);
  } else if (n.firstElementChild) {
    var list = n.getElementsByTagName('script');
    for (var i = 0; i < list.length; i++) tvfix.parsed(list[i]);
  }
}

function hookDom() {
  var NP = window.Node && Node.prototype;
  var EP = window.Element && Element.prototype;
  wrapInsert(NP, 'appendChild', 0);
  wrapInsert(NP, 'insertBefore', 0);
  wrapInsert(NP, 'replaceChild', 0);
  wrapInsert(EP, 'insertAdjacentElement', 1);
  wrapInsert(EP, 'append', -1);
  wrapInsert(EP, 'prepend', -1);
  wrapInsert(EP, 'before', -1);
  wrapInsert(EP, 'after', -1);
  wrapInsert(EP, 'replaceWith', -1);

  wrapSrcSetter(window.HTMLScriptElement, 'src');
  wrapSrcSetter(window.HTMLIFrameElement, 'src');

  var setAttr = EP.setAttribute;
  EP.setAttribute = function (name, value) {
    if (this.nodeName === 'SCRIPT' && String(name).toLowerCase() === 'src') tvfix.settingSrc(this, value);
    if (
      state.on &&
      (this.nodeName === 'SCRIPT' || this.nodeName === 'IFRAME') &&
      String(name).toLowerCase() === 'src' &&
      isAdUrl(value)
    ) {
      noteBlocked(this.nodeName.toLowerCase());
      if (this.nodeName === 'SCRIPT') {
        this.type = 'javascript/blocked';
        fireError(this);
      }
      return;
    }
    return setAttr.apply(this, arguments);
  };

  // Elements written by the HTML parser or innerHTML. For parser-inserted
  // scripts the observer runs before the parser executes them.
  var mo = new MutationObserver(function (records) {
    for (var r = 0; r < records.length; r++) {
      var added = records[r].addedNodes;
      for (var i = 0; i < added.length; i++) {
        var n = added[i];
        if (n.nodeType !== 1) continue;
        if (!state.on) {
          prepareFrames(n);
          parsedScripts(n);
          continue;
        }
        if (SRC_ATTR[n.nodeName]) {
          if (isAdElement(n)) {
            neutralise(n);
            if (n.nodeName !== 'SCRIPT' && n.parentNode) n.parentNode.removeChild(n);
          }
        } else if (n.firstElementChild) {
          scrub(n);
        }
        prepareFrames(n);
        parsedScripts(n);
      }
    }
  });
  mo.observe(document, { childList: true, subtree: true });
}

// ---------------------------------------------------------------- network

function hookNetwork() {
  if (window.fetch) {
    var origFetch = window.fetch;
    window.fetch = function (input) {
      var url = input && typeof input === 'object' && input.url ? input.url : input;
      if (state.on && isAdUrl(url)) {
        noteBlocked('fetch');
        return Promise.reject(new TypeError('Failed to fetch'));
      }
      return origFetch.apply(this, arguments);
    };
  }

  var XP = window.XMLHttpRequest && XMLHttpRequest.prototype;
  if (XP) {
    var origOpen = XP.open;
    var origSend = XP.send;
    XP.open = function (method, url) {
      this.__brewserBlocked = state.on && isAdUrl(url);
      return origOpen.apply(this, arguments);
    };
    XP.send = function () {
      if (this.__brewserBlocked) {
        noteBlocked('xhr');
        var xhr = this;
        setTimeout(function () {
          try {
            xhr.dispatchEvent(new Event('error'));
            xhr.dispatchEvent(new Event('loadend'));
          } catch (e) {
            // ignore
          }
        }, 0);
        return;
      }
      return origSend.apply(this, arguments);
    };
  }

  if (navigator.sendBeacon) {
    var origBeacon = navigator.sendBeacon;
    navigator.sendBeacon = function (url) {
      if (state.on && isAdUrl(url)) return true;
      return origBeacon.apply(navigator, arguments);
    };
  }
}

// ---------------------------------------------------------------- popups

function noop() {}

function fakeWindow() {
  var doc = { write: noop, writeln: noop, open: noop, close: noop, body: null };
  return {
    closed: false,
    opener: null,
    document: doc,
    location: { href: '', assign: noop, replace: noop },
    close: function () {
      this.closed = true;
    },
    focus: noop,
    blur: noop,
    postMessage: noop,
    moveTo: noop,
    resizeTo: noop
  };
}

function blockedOpen() {
  noteBlocked('popup');
  return fakeWindow();
}

function sealOpen(win, fn) {
  try {
    Object.defineProperty(win, 'open', {
      configurable: false,
      get: function () {
        return fn;
      },
      set: noop
    });
  } catch (e) {
    try {
      win.open = fn;
    } catch (e2) {
      // cross-origin or locked
    }
  }
}

function hookPopups() {
  var origOpen = window.open;
  // Always on, even with ads allowed: a TV has no tabs, and a popup would
  // take over the whole app.
  var guardedOpen = function (url) {
    var host = url ? hostOf(url) : '';
    // A page opening one of its own pages because you clicked: show it here.
    if (state.userClick && url && host && !(state.on && isAdHost(host)) && sameSite(host, location.hostname)) {
      location.href = url;
      return window;
    }
    return blockedOpen();
  };
  sealOpen(window, guardedOpen);

  // Ad scripts grab a clean window.open from a fresh same-origin iframe.
  var d = window.HTMLIFrameElement && Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
  if (d && d.get && d.configurable) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      configurable: true,
      enumerable: d.enumerable,
      get: function () {
        var w = d.get.call(this);
        if (w) {
          try {
            if (!w.__brewserSealed) {
              w.__brewserSealed = true;
              sealOpen(w, blockedOpen);
            }
          } catch (e) {
            // cross-origin frame: its own copy of Brewser handles it
          }
        }
        return w;
      }
    });
  }

  window.addEventListener('click', onLinkClick, true);
}

function closestLink(el) {
  while (el && el.nodeType === 1) {
    if (el.nodeName === 'A' || el.nodeName === 'AREA') return el.href ? el : null;
    el = el.parentNode;
  }
  return null;
}

function hide(el) {
  el.className += ' __brewser_hidden';
  try {
    el.style.setProperty('display', 'none', 'important');
  } catch (e) {
    // ignore
  }
}

function onLinkClick(e) {
  var a = closestLink(e.target);
  if (!a) return;
  var href = a.href;
  if (!/^https?:/i.test(href)) return;
  var host = hostOf(href);
  if (state.on && isAdHost(host)) {
    e.preventDefault();
    e.stopImmediatePropagation();
    hide(a);
    noteBlocked('link');
    return;
  }
  var target = (a.getAttribute('target') || '').toLowerCase();
  if (!target || target === '_self' || target === '_top' || target === '_parent') return;

  var byUser = state.userClick || e.isTrusted;
  var crossSite = !sameSite(host, location.hostname);
  if (!byUser || (crossSite && (!isTop || isClickCatcher(a)))) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (byUser) hide(a);
    noteBlocked('popup');
    return;
  }
  // No tabs on a TV: open it in this screen instead of a new window.
  a.setAttribute('target', '_self');
  setTimeout(function () {
    a.setAttribute('target', target);
  }, 0);
}

// ---------------------------------------------------------------- overlays

function isTransparent(color) {
  return !color || color === 'transparent' || /rgba\([^)]*,\s*0(\.0+)?\s*\)$/.test(color);
}

function looksInvisible(el, cs) {
  if (parseFloat(cs.opacity) <= 0.05 || cs.visibility === 'hidden') return true;
  if (cs.backgroundImage && cs.backgroundImage !== 'none') return false;
  if (!isTransparent(cs.backgroundColor)) return false;
  if ((el.textContent || '').replace(/\s+/g, '').length > 0) return false;
  if (el.querySelector('img,svg,picture,canvas')) return false;
  return true;
}

// The element that is an invisible click-catching layer at `el`, or null.
// Catchers are big positioned layers with nothing visible in them that sit
// above the page: either cross-site links, or high fixed layers.
export function isClickCatcher(el) {
  var vw = window.innerWidth;
  var vh = window.innerHeight;
  var area = vw * vh;
  for (var n = el, depth = 0; n && n.nodeType === 1 && depth < 5; n = n.parentElement, depth++) {
    if (n === document.body || n === document.documentElement) break;
    var cs = window.getComputedStyle(n);
    if (!cs || (cs.position !== 'fixed' && cs.position !== 'absolute')) continue;
    var r = n.getBoundingClientRect();
    var w = Math.min(r.right, vw) - Math.max(r.left, 0);
    var h = Math.min(r.bottom, vh) - Math.max(r.top, 0);
    if (w <= 0 || h <= 0 || w * h < area * 0.4) continue;
    if (n.querySelector('video,iframe,frame,embed,object')) continue;
    if (!looksInvisible(n, cs)) continue;
    var crossLink = n.nodeName === 'A' && n.href && !sameSite(hostOf(n.href), location.hostname);
    if (crossLink) return n;
    if (cs.position === 'fixed' && (parseInt(cs.zIndex, 10) || 0) >= 100) return n;
  }
  return null;
}

export function removeCatcher(el) {
  hide(el);
  noteBlocked('overlay');
}

// ---------------------------------------------------------------- on / off

function applyStyle() {
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.textContent = COSMETIC_CSS;
  }
  if (state.on) {
    var parent = document.head || document.documentElement;
    if (parent && styleEl.parentNode !== parent) parent.appendChild(styleEl);
  } else if (styleEl.parentNode) {
    styleEl.parentNode.removeChild(styleEl);
  }
}

function eachFrame(fn) {
  var tags = ['iframe', 'frame'];
  for (var t = 0; t < tags.length; t++) {
    var list = document.getElementsByTagName(tags[t]);
    for (var i = 0; i < list.length; i++) fn(list[i]);
  }
}

export function setEnabled(value) {
  state.on = !!value;
  applyStyle();
  eachFrame(function (f) {
    send(f.contentWindow, 'cfg', { on: state.on });
  });
}

export function init(enabled) {
  state.on = enabled !== false;
  hookDom();
  hookNetwork();
  hookPopups();

  if (document.documentElement) applyStyle();
  else document.addEventListener('DOMContentLoaded', applyStyle);
  // Frames the page already has when Brewser starts.
  prepareAllFrames();
  // Pages sometimes rebuild <head>; put the style back if it goes missing.
  setInterval(applyStyle, 3000);

  on('blocked', function (kind) {
    noteBlocked(kind);
  });
  on('hello', function (d, source) {
    var f = frameFor(source);
    if (f) f.__brewserHello = true;
    send(source, 'cfg', { on: state.on });
  });
  on('cfg', function (d, source) {
    if (fromParent(source) && d && typeof d.on === 'boolean' && d.on !== state.on) setEnabled(d.on);
  });
  sendUp('hello');
}
