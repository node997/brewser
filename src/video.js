// Remote control for the page's video: play/pause, seek, stop, fill screen.
// Runs in every frame. Frames that play video tell their parent, so the top
// frame knows which embedded player to send commands to.

import { send, sendUp, on, frameFor, fromParent, isTop } from './messaging';
import { noteEvent } from './diag';
import { toast } from './ui';

var FILL_CLASS = '__brewser_fill';
var FILL_CSS =
  '.' + FILL_CLASS + '{position:fixed!important;left:0!important;top:0!important;' +
  'right:auto!important;bottom:auto!important;width:100vw!important;height:100vh!important;' +
  'max-width:none!important;max-height:none!important;min-width:0!important;min-height:0!important;' +
  'margin:0!important;padding:0!important;border:0!important;transform:none!important;' +
  'z-index:2147483646!important;background:#000!important;object-fit:contain!important}';

var fillEl = null; // element we stretched with CSS in this frame
var fillFrame = null; // frame we asked to fill (top frame only)
var styleAdded = false;
var lastReport = 0;

function visibleArea(el) {
  var r = el.getBoundingClientRect();
  var w = Math.min(r.right, window.innerWidth) - Math.max(r.left, 0);
  var h = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
  return w > 0 && h > 0 ? w * h : 0;
}

export function mainVideo() {
  var vids = document.getElementsByTagName('video');
  var best = null;
  var bestArea = 0;
  for (var i = 0; i < vids.length; i++) {
    var a = visibleArea(vids[i]);
    if (a > bestArea) {
      best = vids[i];
      bestArea = a;
    }
  }
  return best;
}

// The frame most likely to hold the page's player: one that reported video,
// else the biggest frame covering a fair part of the screen.
export function videoFrame() {
  var frames = document.getElementsByTagName('iframe');
  var best = null;
  var bestScore = 0;
  var minArea = window.innerWidth * window.innerHeight * 0.1;
  for (var i = 0; i < frames.length; i++) {
    var a = visibleArea(frames[i]);
    if (!a) continue;
    var score = frames[i].__brewserVideo ? a * 10 : a >= minArea ? a : 0;
    if (score > bestScore) {
      best = frames[i];
      bestScore = score;
    }
  }
  return best;
}

function play(v) {
  try {
    var p = v.play();
    if (p && p.catch) p.catch(function () {});
  } catch (e) {
    // ignore
  }
}

function act(v, a, arg) {
  if (a === 'toggle') {
    if (v.paused || v.ended) play(v);
    else v.pause();
  } else if (a === 'play') play(v);
  else if (a === 'pause' || a === 'stop') v.pause();
  else if (a === 'seek') {
    var t = v.currentTime + arg;
    if (isFinite(v.duration)) t = Math.min(t, v.duration - 0.5);
    v.currentTime = Math.max(0, t);
  }
}

// Runs a command on the main video here or in the player frame.
// Returns a short description for on-screen feedback, or null if no video.
export function command(a, arg) {
  var v = mainVideo();
  if (v) {
    act(v, a, arg);
    if (a === 'toggle') return v.paused ? 'Paused' : 'Playing';
    if (a === 'seek') return (arg > 0 ? '+' : '') + arg + ' s';
    return a === 'play' ? 'Playing' : 'Paused';
  }
  var f = videoFrame();
  if (f) {
    send(f.contentWindow, 'media', { a: a, arg: arg });
    if (a === 'seek') return (arg > 0 ? '+' : '') + arg + ' s';
    return a === 'toggle' ? 'Play / Pause' : a === 'play' ? 'Playing' : 'Paused';
  }
  return null;
}

function addStyle() {
  if (styleAdded) return;
  var s = document.createElement('style');
  s.textContent = FILL_CSS;
  (document.head || document.documentElement).appendChild(s);
  styleAdded = true;
}

function cssFill(el) {
  addStyle();
  clearCssFill();
  el.className += ' ' + FILL_CLASS;
  fillEl = el;
}

function clearCssFill() {
  if (!fillEl) return;
  fillEl.className = fillEl.className.replace(new RegExp('\\s*' + FILL_CLASS, 'g'), '');
  fillEl = null;
}

// Child frames: stretch the local video (or the next player frame down).
function fillHere(value) {
  if (!value) {
    clearCssFill();
    if (fillFrame) send(fillFrame.contentWindow, 'fill', false);
    fillFrame = null;
    return;
  }
  var v = mainVideo();
  if (v) {
    cssFill(v);
    return;
  }
  var f = videoFrame();
  if (f) {
    cssFill(f);
    fillFrame = f;
    send(f.contentWindow, 'fill', true);
  }
}

export function fullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || document.webkitCurrentFullScreenElement || null;
}

var PLAYER_TAGS = { VIDEO: 1, IFRAME: 1, EMBED: 1, OBJECT: 1 };

// The element showing a video full screen, if any. Some TVs report the whole
// page as full screen; that is not a video and must not take the arrow keys
// away from the cursor.
function fullscreenPlayer() {
  var el = fullscreenElement();
  if (!el || el === document.documentElement || el === document.body) return null;
  if (PLAYER_TAGS[el.tagName]) return el;
  return el.querySelector && el.querySelector('video,iframe,embed,object') ? el : null;
}

export function isFilled() {
  return !!(fillEl || fullscreenPlayer());
}

function requestFullscreen(el) {
  var fn = el.requestFullscreen || el.webkitRequestFullscreen || el.webkitRequestFullScreen;
  if (!fn) return false;
  try {
    var p = fn.call(el);
    if (p && p.catch) {
      p.catch(function () {
        cssFill(el);
      });
    }
    return true;
  } catch (e) {
    return false;
  }
}

function exitFullscreen() {
  var fn = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen;
  if (fn) {
    try {
      var p = fn.call(document);
      if (p && p.catch) p.catch(function () {});
    } catch (e) {
      // ignore
    }
  }
}

// Top frame: make the video fill the screen (or undo it).
// Returns a message for the user.
export function toggleFill() {
  if (isFilled()) {
    exitFill();
    return 'Normal view';
  }
  var target = mainVideo();
  if (!target) {
    target = videoFrame();
    if (!target) return 'No video on this page';
    fillFrame = target;
    send(target.contentWindow, 'fill', true);
  }
  if (!requestFullscreen(target)) cssFill(target);
  return 'Full screen video. Back to exit';
}

export function exitFill() {
  if (fullscreenPlayer()) exitFullscreen();
  clearCssFill();
  if (fillFrame) send(fillFrame.contentWindow, 'fill', false);
  fillFrame = null;
}

function report() {
  var now = Date.now();
  if (now - lastReport < 2000) return;
  lastReport = now;
  sendUp('hasvideo');
}

// Records videos the browser refused to start, wherever they are, for the
// menu's check line (top frame), with a tip when it is the autoplay rule.
function noteRefused(name) {
  if (!isTop) {
    sendUp('note', name);
    return;
  }
  noteEvent('video refused to start (' + name + ')');
  if (name === 'NotAllowedError') toast('The TV did not let this video start. Hold OK and choose Open player', 5000);
}

function watchPlay() {
  var MP = window.HTMLMediaElement && HTMLMediaElement.prototype;
  var orig = MP && MP.play;
  if (typeof orig !== 'function') return;
  MP.play = function () {
    var p = orig.apply(this, arguments);
    if (p && typeof p.then === 'function') {
      p.then(null, function (err) {
        var name = err && err.name;
        if (name && name !== 'AbortError') noteRefused(name);
      });
    }
    return p;
  };
}

// Player errors (JW Player logs "JW Player Error 232403. ...") go to the
// check line: the code says what really failed, whatever the message on the
// screen claims.
function notePlayerError(text) {
  if (!isTop) {
    sendUp('playerr', text);
    return;
  }
  noteEvent('player error ' + text);
}

function watchPlayerErrors() {
  var c = window.console;
  if (!c || typeof c.error !== 'function') return;
  var orig = c.error;
  c.error = function (first) {
    try {
      var m = typeof first === 'string' && /(JW Player Error \d+|VIDEOJS: ERROR[^\n]{0,60}|hls\.js[^\n]{0,20}error[^\n]{0,40})/i.exec(first);
      if (m) notePlayerError(m[1]);
    } catch (e) {
      // ignore
    }
    return orig.apply(this, arguments);
  };
}

export function init() {
  watchPlay();
  watchPlayerErrors();
  on('playerr', function (text) {
    if (typeof text === 'string') notePlayerError(text.slice(0, 80));
  });
  on('note', function (name) {
    if (typeof name === 'string') noteRefused(name);
  });
  if (!isTop) {
    document.addEventListener('loadedmetadata', report, true);
    document.addEventListener('play', report, true);
    on('media', function (d, source) {
      if (fromParent(source) && d) command(d.a, d.arg);
    });
    on('fill', function (value, source) {
      if (fromParent(source)) fillHere(value);
    });
  }
  on('hasvideo', function (d, source) {
    var f = frameFor(source);
    if (!f) return;
    f.__brewserVideo = true;
    if (!isTop) report();
  });

  var onFsChange = function () {
    if (!fullscreenElement() && fillFrame && !fillEl) {
      send(fillFrame.contentWindow, 'fill', false);
      fillFrame = null;
    }
  };
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);
  var onFsError = function () {
    var target = fillFrame || mainVideo();
    if (target) cssFill(target);
  };
  document.addEventListener('fullscreenerror', onFsError);
  document.addEventListener('webkitfullscreenerror', onFsError);
}
