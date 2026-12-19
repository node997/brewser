// "TV fix": runs pages whose scripts are too new for the TV's browser engine.
//
// Older TVs run old Chromium engines (a 2019 TV runs Chromium 63). Modern
// sites, and most video players, are written in newer JavaScript (a?.b,
// a ?? b, catch {}, class fields). The old engine can't read such a script
// at all, so the player never starts and its spinner keeps turning.
//
// Brewser leaves pages alone until one of them fails that way: it then
// checks the page's scripts, and if one can't be read by this engine it
// remembers the site and loads the page again in TV fix mode. In that mode
// Brewser runs the page's scripts itself, in their original order, and
// rewrites the ones the engine can't read into older JavaScript first, with
// Sucrase (fast), or Babel for rarer syntax. Both are loaded only then.

import { VERSION } from '../diag';
import { isTop, sendUp, on } from '../messaging';
import { toast } from '../ui';
import { noteEvent } from '../diag';

// (A new key: 1.0.4 could remember sites by mistake; settings.js clears the
// old one.)
var FLAG_KEY = 'brewser.tvfix2';
// jsDelivr first; GitHub directly if jsDelivr is busy (it answers "too many
// requests" at times).
var LOWER_URLS = [
  'https://cdn.jsdelivr.net/gh/node997/brewser@' + VERSION + '/dist/lower.js',
  'https://raw.githubusercontent.com/node997/brewser/v' + VERSION + '/dist/lower.js',
  'https://cdn.jsdelivr.net/gh/node997/brewser/dist/lower.js'
];
var BABEL_URL = 'https://cdn.jsdelivr.net/npm/@babel/standalone@7.29.21/babel.min.js';
var JS_TYPES = /^(|text\/javascript|application\/javascript|application\/x-javascript|text\/ecmascript|application\/ecmascript|text\/jscript)$/;
var HELD_TYPE = 'text/brewser-held';
var CHECK_LIMIT = 6 * 1024 * 1024; // bytes of script checked after a failure

var engine = +((/Chrome\/(\d+)/.exec(navigator.userAgent) || [])[1] || 0) || 47;
var forced = false; // tests: treat every page script as unreadable
var old = false; // this engine lacks syntax modern sites use
var evalOK = false;
var active = false; // TV fix mode for this page
var inlineOK = null;

var queue = []; // parser-inserted (and ordered) scripts, in order
var draining = false;
var lowerLoad = null;
var babelLoad = null;
var domDone = false;
var winDone = false;
var late = [];
var checking = false;
var running = false; // a held script is running right now
var redeclared = false; // a script run again clashed with its first run

// ------------------------------------------------------------- helpers

function parses(code) {
  try {
    new Function(code);
    return true;
  } catch (e) {
    return false;
  }
}

// Can this engine read this page script as it is?
function readable(code) {
  return !forced && parses(code);
}

function isClassic(el) {
  if (el.hasAttribute('nomodule')) return false;
  var t = (el.getAttribute('type') || '').replace(/^\s+|\s+$/g, '').toLowerCase();
  return JS_TYPES.test(t);
}

function eligible(el) {
  return el && el.nodeName === 'SCRIPT' && !el.__brewserSeen && !el.__brewserOwn && isClassic(el);
}

function shortName(url) {
  var m = /([^/?#]+)(?:[?#].*)?$/.exec(url || '');
  return m ? m[1] : 'inline script';
}

function report(text, showToast) {
  if (!isTop) {
    sendUp('tvfix', { text: text, toast: !!showToast });
    return;
  }
  noteEvent(text);
  if (showToast) toast(showToast === true ? 'Fixing this page for your TV' : showToast, 4000);
}

function storage() {
  try {
    return window.localStorage;
  } catch (e) {
    return null;
  }
}

function flagged() {
  var s = storage();
  try {
    return !!s && s.getItem(FLAG_KEY) === '1';
  } catch (e) {
    return false;
  }
}

function setFlag() {
  var s = storage();
  try {
    s.setItem(FLAG_KEY, '1');
    return s.getItem(FLAG_KEY) === '1';
  } catch (e) {
    return false;
  }
}

function getText(url, cb) {
  var x = new XMLHttpRequest();
  var done = false;
  var finish = function (text) {
    if (done) return;
    done = true;
    cb(text);
  };
  try {
    x.open('GET', url, true);
    x.onload = function () {
      finish(x.status >= 200 && x.status < 300 ? x.responseText : null);
    };
    x.onerror = x.onabort = x.ontimeout = function () {
      finish(null);
    };
    x.timeout = 20000;
    x.send();
  } catch (e) {
    finish(null);
  }
}

function event(type) {
  var ev = document.createEvent('Event');
  ev.initEvent(type, false, false);
  return ev;
}

function fire(el, type) {
  try {
    el.dispatchEvent(event(type));
  } catch (e) {
    // ignore
  }
}

function placeAfter(node, ref) {
  var parent = ref && ref.parentNode;
  if (parent) parent.insertBefore(node, ref.nextSibling);
  else (document.head || document.documentElement).appendChild(node);
}

// ------------------------------------------------------------- running code

// Do inline scripts run on this page (no blocking security policy)?
function inlineWorks() {
  if (inlineOK !== null) return inlineOK;
  var s = document.createElement('script');
  s.__brewserOwn = s.__brewserSeen = true;
  s.text = 'window.__brewserInline=1';
  (document.head || document.documentElement).appendChild(s);
  s.parentNode.removeChild(s);
  inlineOK = window.__brewserInline === 1;
  return inlineOK;
}

// Runs code as if it were the script `orig`: same place, same
// document.currentScript, and document.write lands right after it.
function runAs(orig, code, name) {
  var doc = document;
  var write = doc.write;
  var writeln = doc.writeln;
  var writeHere = function () {
    var html = Array.prototype.join.call(arguments, '');
    try {
      var frag = doc.createRange().createContextualFragment(html);
      placeAfter(frag, orig);
    } catch (e) {
      // ignore
    }
  };
  var onloadBefore = window.onload;
  try {
    Object.defineProperty(doc, 'currentScript', {
      configurable: true,
      get: function () {
        return orig;
      }
    });
  } catch (e) {
    // ignore
  }
  doc.write = writeHere;
  running = true;
  doc.writeln = function () {
    writeHere(Array.prototype.join.call(arguments, '') + '\n');
  };
  try {
    if (inlineWorks()) {
      var s = document.createElement('script');
      s.__brewserOwn = s.__brewserSeen = true;
      if (orig.nonce) s.nonce = orig.nonce;
      s.text = code + '\n//# sourceURL=' + name;
      placeAfter(s, orig);
      if (s.parentNode) s.parentNode.removeChild(s);
    } else {
      (0, eval)(code + '\n//# sourceURL=' + name);
    }
  } catch (e) {
    // The page's own error; it is reported like any script error.
    setTimeout(function () {
      throw e;
    }, 0);
  } finally {
    running = false;
    delete doc.currentScript;
    doc.write = write;
    doc.writeln = writeln;
  }
  if (winDone && window.onload !== onloadBefore && typeof window.onload === 'function') {
    late.push([window, 'load', window.onload]);
  }
  flushLate();
}

// Lets the browser load and run the script itself (when Brewser can't read
// it, e.g. another site's script without permission to read it).
function runNative(orig, src, done) {
  var s = document.createElement('script');
  s.__brewserOwn = s.__brewserSeen = true;
  for (var i = 0; i < orig.attributes.length; i++) {
    var a = orig.attributes[i];
    if (a.name !== 'type' && a.name !== 'src' && !/^on/i.test(a.name)) s.setAttribute(a.name, a.value);
  }
  var t = orig.__brewserType;
  if (t) s.setAttribute('type', t);
  s.async = false;
  var finished = false;
  var finish = function (type) {
    if (finished) return;
    finished = true;
    fire(orig, type);
    flushLate();
    done();
  };
  s.onload = function () {
    finish('load');
  };
  s.onerror = function () {
    finish('error');
  };
  setTimeout(function () {
    finish('load');
  }, 30000);
  s.src = src;
  placeAfter(s, orig);
}

// ------------------------------------------------------------- rewriting

function loadScript(urls, check, cb) {
  var i = 0;
  var next = function () {
    if (i >= urls.length) return cb(false);
    getText(urls[i++], function (text) {
      if (text === null) return next();
      var s = document.createElement('script');
      s.__brewserOwn = s.__brewserSeen = true;
      try {
        if (inlineWorks()) {
          s.text = text;
          (document.head || document.documentElement).appendChild(s);
          s.parentNode.removeChild(s);
        } else {
          (0, eval)(text);
        }
      } catch (e) {
        // ignore
      }
      if (check()) cb(true);
      else next();
    });
  };
  next();
}

function withLower(cb) {
  if (!lowerLoad) {
    var waiting = [];
    lowerLoad = waiting;
    loadScript((__TEST__ && window.__brewserLowerUrls) || LOWER_URLS, function () {
      return typeof window.__brewserLower === 'function';
    }, function (ok) {
      lowerLoad = ok;
      for (var i = 0; i < waiting.length; i++) waiting[i](ok);
    });
  }
  if (lowerLoad === true || lowerLoad === false) cb(lowerLoad);
  else lowerLoad.push(cb);
}

function withBabel(cb) {
  if (!babelLoad) {
    var waiting = [];
    babelLoad = waiting;
    loadScript([BABEL_URL], function () {
      return !!(window.Babel && window.Babel.transform);
    }, function (ok) {
      babelLoad = ok;
      for (var i = 0; i < waiting.length; i++) waiting[i](ok);
    });
  }
  if (babelLoad === true || babelLoad === false) cb(babelLoad);
  else babelLoad.push(cb);
}

function viaBabel(code, cb) {
  withBabel(function (ok) {
    if (!ok) return cb(null);
    try {
      var out = window.Babel.transform(code, {
        presets: [['env', { targets: { chrome: String(engine) }, modules: false }]],
        sourceType: 'script',
        compact: true,
        comments: false,
        babelrc: false,
        configFile: false
      }).code;
      cb(parses(out) ? out : null);
    } catch (e) {
      cb(null);
    }
  });
}

// Rewrites code for this engine; cb(newCode) or cb(null) if it can't.
function lower(code, cb) {
  withLower(function (ok) {
    var out = null;
    if (ok) {
      try {
        out = window.__brewserLower(code);
      } catch (e) {
        out = null;
      }
    }
    if (out !== null && parses(out)) return cb(out);
    viaBabel(code, cb);
  });
}

// Runs one held script; calls done() when it has run.
function runItem(item, done) {
  var orig = item.el;
  var name = item.src || location.href.split('#')[0] + '#inline-script';
  var withCode = function (code) {
    if (code === null) {
      if (item.src) return runNative(orig, item.src, done);
      done();
      return;
    }
    if (readable(code)) {
      if (item.src && code.indexOf('import(') !== -1) return runNative(orig, item.src, done);
      runAs(orig, code, name);
      if (item.src) fire(orig, 'load');
      done();
      return;
    }
    lower(code, function (fixed) {
      if (fixed === null) {
        report('TV fix: could not rewrite ' + shortName(item.src));
        if (item.src) return runNative(orig, item.src, done);
        runAs(orig, code, name);
        done();
        return;
      }
      report('TV fix: rewrote ' + shortName(item.src));
      runAs(orig, fixed, name);
      if (item.src) fire(orig, 'load');
      done();
    });
  };
  if (item.src) {
    if (!item.text) {
      item.text = [];
      getText(item.src, function (t) {
        var waiting = item.text;
        item.text = t;
        for (var i = 0; i < waiting.length; i++) waiting[i](t);
      });
    }
    if (Array.isArray(item.text)) item.text.push(withCode);
    else withCode(item.text);
  } else {
    withCode(orig.text);
  }
}

function prefetch(item) {
  if (!item.src || item.text) return;
  item.text = [];
  getText(item.src, function (t) {
    var waiting = item.text;
    item.text = t;
    for (var i = 0; i < waiting.length; i++) waiting[i](t);
  });
}

function drain() {
  if (draining || repairing) return;
  var item = queue.shift();
  if (!item) {
    if (redeclared) reloadOnce();
    return;
  }
  draining = true;
  runItem(item, function () {
    draining = false;
    drain();
  });
}

function hold(el, src) {
  el.__brewserSeen = true;
  el.__brewserType = el.getAttribute('type');
  el.setAttribute('type', HELD_TYPE);
  return { el: el, src: src || '' };
}

// ------------------------------------------------------------- late events

// Scripts now run after the page finished loading, so DOMContentLoaded and
// load handlers they add would never be called: call them.
function flushLate() {
  if (!late.length) return;
  var list = late;
  late = [];
  setTimeout(function () {
    list.sort(function (a, b) {
      return (a[1] === 'load') - (b[1] === 'load');
    });
    for (var i = 0; i < list.length; i++) {
      var target = list[i][0];
      var fn = list[i][2];
      try {
        if (typeof fn === 'function') fn.call(target, event(list[i][1]));
        else if (fn && typeof fn.handleEvent === 'function') fn.handleEvent(event(list[i][1]));
      } catch (e) {
        setTimeout(rethrow(e), 0);
      }
    }
  }, 0);
}

function rethrow(e) {
  return function () {
    throw e;
  };
}

function watchLateListeners() {
  var ETP = window.EventTarget && EventTarget.prototype;
  var target = ETP && ETP.addEventListener ? ETP : Node.prototype;
  var orig = target.addEventListener;
  target.addEventListener = function (type, fn) {
    if (fn && (this === window || this === document)) {
      if ((type === 'DOMContentLoaded' && domDone) || (type === 'load' && winDone && this === window)) {
        late.push([this, type, fn]);
        flushLate();
      }
    }
    return orig.apply(this, arguments);
  };
  if (target !== window && window.addEventListener !== target.addEventListener) {
    // Old engines keep addEventListener on window itself.
    var winAdd = window.addEventListener;
    window.addEventListener = function (type, fn) {
      if (fn && ((type === 'DOMContentLoaded' && domDone) || (type === 'load' && winDone))) {
        late.push([window, type, fn]);
        flushLate();
      }
      return winAdd.apply(this, arguments);
    };
  }
}

// ------------------------------------------------------------- hooks

// The HTML parser added a script (called before the parser runs it).
export function parsed(el) {
  if (!active || document.readyState !== 'loading' || !eligible(el)) return;
  var item = hold(el, el.getAttribute('src') ? el.src : '');
  prefetch(item);
  queue.push(item);
  drain();
}

// A page script is about to insert a node: hold scripts in it.
export function inserting(node) {
  if (!active || !node || (node.nodeType !== 1 && node.nodeType !== 11)) return;
  if (node.nodeName === 'SCRIPT') {
    holdDynamic(node);
    return;
  }
  if (!node.querySelectorAll || !node.firstElementChild) return;
  var list = node.querySelectorAll('script');
  for (var i = 0; i < list.length; i++) holdDynamic(list[i]);
}

function holdDynamic(el) {
  if (!eligible(el)) return;
  var src = el.getAttribute('src') ? el.src : '';
  if (!src) {
    var code = el.text;
    if (!code || readable(code)) {
      el.__brewserSeen = !!code; // an empty one may get code or a src later
      return;
    }
    if (typeof window.__brewserLower === 'function') {
      try {
        var fixed = window.__brewserLower(code);
        if (parses(fixed)) {
          el.__brewserSeen = true;
          el.text = fixed;
          report('TV fix: rewrote ' + shortName(''));
          return;
        }
      } catch (e) {
        // fall through to holding it
      }
    }
  }
  var item = hold(el, src);
  prefetch(item);
  if (el.async === false && src) {
    queue.push(item);
    drain();
  } else {
    runItem(item, function () {});
  }
}

// A page script set the src of a script already in the page.
// Returns true if Brewser took it over.
export function settingSrc(el, url) {
  if (!active || !el || el.nodeName !== 'SCRIPT' || el.__brewserSeen || el.__brewserOwn) return false;
  var de = document.documentElement;
  if (!de || !de.contains(el) || el.getAttribute('src') || !isClassic(el)) return false;
  var item = hold(el, '');
  el.__brewserSrcValue = url;
  var a = document.createElement('a');
  a.href = url;
  item.src = a.href;
  prefetch(item);
  runItem(item, function () {});
  return true;
}

// ------------------------------------------------------------- detection

function scriptsToCheck() {
  var list = document.getElementsByTagName('script');
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var el = list[i];
    if (el.__brewserOwn || el.__brewserSeen || !isClassic(el)) continue;
    out.push(el);
  }
  return out;
}

// Module code (import/export) fails as an ordinary script in every browser,
// new or old: it is the site's mistake, not something the TV fix can help.
var MODULE_CODE = /(^|[;}\n\r])\s*(export\s*(\{|\*|default\b|const\b|let\b|var\b|function\b|class\b|async\b)|import\s*(\{|\*|["']|[A-Za-z_$][\w$]*\s*(,|from\b)))/;
// Newer syntax only Babel rewrites (private fields, ??=, ||=, &&=, static
// blocks, named regex groups).
var BABEL_ONLY = /#[A-Za-z_$]|\?\?=|\|\|=|&&=|static\s*\{|\(\?<[A-Za-z]/;

// Is this script too new for this engine, in a way Brewser can fix?
// done(true/false), possibly later (it may load the rewriter to find out).
function tooNew(code, done) {
  if (!code || readable(code) || MODULE_CODE.test(code)) return done(false);
  if (forced) return done(true);
  reallyTooNew(code, done);
}

// The same, ignoring the tests' "pretend to be an old engine" switch: used
// to decide which scripts never ran, so none is run twice.
function reallyTooNew(code, done) {
  if (!code || parses(code) || MODULE_CODE.test(code)) return done(false);
  withLower(function (ok) {
    var fixed = false;
    if (ok) {
      try {
        fixed = parses(window.__brewserLower(code));
      } catch (e) {
        fixed = false;
      }
    }
    done(fixed || BABEL_ONLY.test(code));
  });
}

// Reads the scripts already in the page, in order, until test(code, done)
// says one is bad. cb(index or -1, scripts, codes).
function firstBad(list, test, cb) {
  var codes = [];
  var bytes = 0;
  var i = 0;
  var next = function () {
    if (i >= list.length || bytes > CHECK_LIMIT) return cb(-1, list, codes);
    var n = i++;
    var el = list[n];
    var judge = function (code) {
      if (code === null) return next();
      bytes += code.length;
      test(code, function (bad) {
        if (bad) cb(n, list, codes);
        else next();
      });
    };
    if (!el.getAttribute('src')) {
      codes[n] = el.text || '';
      judge(codes[n]);
      return;
    }
    getText(el.src, function (text) {
      codes[n] = text;
      judge(text);
    });
  };
  next();
}

var checks = 0;

// After a script error: is there a script here this engine can't read?
// (At most twice a page: ad-heavy sites report errors all the time.)
function check() {
  if (checking || active || checks >= 2) return;
  checks++;
  checking = true;
  firstBad(scriptsToCheck(), tooNew, function (n, list) {
    checking = false;
    if (n >= 0) activate(list[n]);
  });
}

var checkTimer = 0;

function suspect() {
  if (active || checking || checks >= 2) return;
  clearTimeout(checkTimer);
  checkTimer = setTimeout(check, document.readyState === 'complete' ? 300 : 1500);
}

function looksLikeParseError(msg) {
  return /SyntaxError|Unexpected (token|identifier|string|number|end)|Invalid (regular expression|or unexpected token|destructuring)|missing \) after|Script error/i.test(
    msg || ''
  );
}

// ------------------------------------------------------------- repair

var repairing = false;

// The page may have run past a script this engine can't read before Brewser
// took over (TizenBrew starts Brewser as the page starts, but a page whose
// files are cached is faster). That script never ran at all, and the ones
// after it probably failed without it. Brewser runs them again, from that
// script on, in order and rewritten, before any script that comes later.
function repair() {
  repairing = true;
  firstBad(scriptsToCheck(), reallyTooNew, function (n, list, codes) {
    var items = [];
    for (var i = 0; i < list.length; i++) {
      if (n < 0 || i < n) {
        list[i].__brewserSeen = true; // ran fine
        continue;
      }
      var el = list[i];
      el.__brewserSeen = true;
      var src = el.getAttribute('src') ? el.src : '';
      items.push({ el: el, src: src, text: src && typeof codes[i] === 'string' ? codes[i] : undefined });
    }
    for (var j = items.length - 1; j >= 0; j--) {
      prefetch(items[j]);
      queue.unshift(items[j]);
    }
    if (items.length) report('TV fix: ran ' + items.length + ' script' + (items.length > 1 ? 's' : '') + ' again');
    repairing = false;
    drain();
  });
}

// A script that ran (and failed) before Brewser took over can leave names
// behind (const/let/class) that block running it again. Then the page is
// loaded once more: the site is remembered now, so Brewser holds its scripts
// from the start.
// Returns true if it reloads.
function reloadOnce() {
  redeclared = false;
  var key = 'brewser.tvfix.reloaded';
  var here = location.href.split('#')[0];
  try {
    var ss = window.sessionStorage;
    if (ss.getItem(key) === here) {
      report('TV fix: reloaded once already');
      return false;
    }
    ss.setItem(key, here);
  } catch (e) {
    return false;
  }
  report('TV fix: reloading this page once', 'Fixing this page for your TV');
  setTimeout(function () {
    location.reload();
  }, 200);
  return true;
}

function watchClashes() {
  window.addEventListener('error', function (e) {
    if (running && e && /already been declared/i.test(e.message || '')) redeclared = true;
  }, true);
}

// Turns TV fix mode on (and remembers the site). The page has already run
// (and failed), so it is loaded again once: Brewser then runs its scripts
// from the start. If that isn't possible, they are repaired in place.
function activate(el) {
  if (active) return;
  var name = shortName(el && el.getAttribute('src') ? el.src : '');
  var remembered = setFlag();
  if (!remembered) report("TV fix: can't remember this site");
  report('TV fix: ' + name + ' is too new for this TV', true);
  if (remembered && reloadOnce()) return;
  active = true;
  watchLateListeners();
  watchClashes();
  repair();
}

// ------------------------------------------------------------- start

export function isActive() {
  return active;
}

export function init() {
  forced = !!(__TEST__ && window.__brewserForceTvFix);
  try {
    new Function('');
    evalOK = true;
  } catch (e) {
    evalOK = false;
  }
  // Notes from frames go up to the top frame's check line.
  on('tvfix', function (d) {
    if (!isTop) sendUp('tvfix', d);
    else if (d && typeof d.text === 'string') report(d.text, d.toast ? 'Fixing this player for your TV' : false);
  });
  if (!evalOK) return;
  old =
    forced ||
    !(
      parses('a?.b') &&
      parses('a??b') &&
      parses('try{}catch{}') &&
      parses('class A{x=1;static y=2;#z;static{}}') &&
      parses('a||=b')
    );
  if (!old) return;

  domDone = document.readyState !== 'loading';
  winDone = document.readyState === 'complete';
  document.addEventListener('DOMContentLoaded', function () {
    domDone = true;
  }, true);
  window.addEventListener('load', function () {
    winDone = true;
  }, true);

  if (flagged() || (forced && window.__brewserForceTvFix === 'on')) {
    // A site that needed the fix before: hold its scripts from the start.
    active = true;
    watchLateListeners();
    watchClashes();
    repair();
    return;
  }
  // A script that already failed before Brewser started.
  firstBad(scriptsToCheck(), reallyTooNew, function (n, list) {
    if (n >= 0) activate(list[n]);
  });
  window.addEventListener('error', function (e) {
    if (e && (e.target === window || !e.target || e.target.nodeType === undefined) && looksLikeParseError(e.message)) suspect();
  }, true);
}
