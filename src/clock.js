// Checks the TV's clock.
//
// Video players often make a short-lived access token from the device's
// clock (megaplay, used by anikototv, makes one valid for 90 seconds). If the
// TV's clock is off by more than that, the token is already expired and the
// video host refuses the stream, and the player blames "your ISP". Brewser
// reads the time from the site's own server once per site and session (one
// tiny request) and, if the TV is off by more than 90 seconds, shows the
// pages the right time.

import { isTop, sendUp, on } from './messaging';
import { noteEvent } from './diag';

var LIMIT_MS = 90 * 1000;
var KEY = 'brewser.clock';
var applied = 0;

function session() {
  try {
    return window.sessionStorage;
  } catch (e) {
    return null;
  }
}

function minutes(ms) {
  var m = Math.round(Math.abs(ms) / 60000);
  return m >= 1 ? m + ' min' : Math.round(Math.abs(ms) / 1000) + ' s';
}

function report(offset) {
  var text = 'TV clock ' + minutes(offset) + (offset > 0 ? ' slow' : ' fast') + ', corrected for pages';
  if (isTop) noteEvent(text);
  else sendUp('clock', text);
}

// Shows pages the time plus `offset` milliseconds.
function apply(offset) {
  if (!offset || applied) return;
  applied = offset;
  var Real = window.Date;
  var realNow = Real.now;
  var Fixed = function (a, b, c, d, e, f, g) {
    if (!(this instanceof Fixed)) return new Real(realNow() + offset).toString();
    var n = arguments.length;
    if (n === 0) return new Real(realNow() + offset);
    if (n === 1) return new Real(a);
    return new Real(a, b, n > 2 ? c : 1, n > 3 ? d : 0, n > 4 ? e : 0, n > 5 ? f : 0, n > 6 ? g : 0);
  };
  Fixed.prototype = Real.prototype;
  Fixed.now = function () {
    return realNow() + offset;
  };
  Fixed.parse = Real.parse;
  Fixed.UTC = Real.UTC;
  try {
    Object.defineProperty(Fixed, 'name', { value: 'Date' });
  } catch (e) {
    // ignore
  }
  window.Date = Fixed;
  report(offset);
}

function measure(cb) {
  var p = location.protocol;
  if (p !== 'http:' && p !== 'https:') return;
  var x = new XMLHttpRequest();
  var t0 = Date.now();
  try {
    // A small file every site has; the query keeps it out of the cache.
    x.open('HEAD', location.protocol + '//' + location.host + '/favicon.ico?brewser-clock=' + t0, true);
    x.onload = x.onerror = function () {
      var server = Date.parse(x.getResponseHeader('Date') || '');
      if (!server) return;
      var t1 = Date.now();
      // The header has whole seconds: aim for the middle of that second.
      cb(server + 500 - (t0 + t1) / 2);
    };
    x.send();
  } catch (e) {
    // ignore
  }
}

export function init() {
  if (isTop) {
    on('clock', function (text) {
      if (typeof text === 'string') noteEvent(text);
    });
  } else {
    on('clock', function (text) {
      sendUp('clock', text);
    });
  }
  var ss = session();
  var saved = null;
  try {
    saved = ss && ss.getItem(KEY);
  } catch (e) {
    saved = null;
  }
  if (saved !== null) {
    apply(+saved || 0);
    return;
  }
  measure(function (offset) {
    var use = Math.abs(offset) > LIMIT_MS ? Math.round(offset) : 0;
    try {
      if (ss) ss.setItem(KEY, String(use));
    } catch (e) {
      // ignore
    }
    apply(use);
  });
}
