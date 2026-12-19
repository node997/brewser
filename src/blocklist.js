// Looks hosts up in the ad-server table without unpacking it: the table is a
// base64 string of sorted 5-byte entries (4-byte FNV-1a hash, 1-byte check
// hash). atob() is native and fast, and a binary search reads the decoded
// string directly, so a page pays almost nothing per load.
//
// The table (about 330 KB) is not part of the file TizenBrew puts into every
// page: TizenBrew sends that file to the TV for each page and frame, and a
// big file makes Brewser start after the page's own scripts. Brewser loads
// the table right after it starts instead (see loadList); jsDelivr serves
// each version as a file that never changes, so the TV keeps it cached.

import { ALWAYS_ALLOWED } from './config';
import { VERSION } from './diag';

var LIST_URLS = [
  'https://cdn.jsdelivr.net/gh/node997/brewser@' + VERSION + '/dist/blocklist.txt',
  'https://raw.githubusercontent.com/node997/brewser/v' + VERSION + '/dist/blocklist.txt',
  'https://cdn.jsdelivr.net/gh/node997/brewser/dist/blocklist.txt'
];
var DATA = '';
var table = null;
var entries = 0;
var cache = Object.create(null);
var cacheSize = 0;

// Must match scripts/hash.mjs.
function hash1(s) {
  var h = 0x811c9dc5;
  for (var i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function hash2(s) {
  var h = 5381;
  for (var i = 0; i < s.length; i++) {
    h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0;
  }
  return h & 0xff;
}

function load() {
  if (table !== null) return;
  try {
    table = atob(DATA);
  } catch (e) {
    table = '';
  }
  entries = (table.length / 5) | 0;
}

function useData(text) {
  var data = (text || '').replace(/\s+/g, '');
  if (!data || data.length % 4 !== 0) return false;
  DATA = data;
  table = null;
  cache = Object.create(null);
  cacheSize = 0;
  load();
  return entries > 0;
}

function fetchList(url, sync, cb) {
  try {
    var x = new XMLHttpRequest();
    x.open('GET', url, !sync);
    if (!sync) {
      x.onload = function () {
        cb(x.status === 200 ? x.responseText : null);
      };
      x.onerror = function () {
        cb(null);
      };
    }
    x.send();
    if (sync) cb(x.status === 200 ? x.responseText : null);
  } catch (e) {
    cb(null);
  }
}

// Loads the table before the page goes on (Brewser has already started, so
// the page waits; from the TV's cache this takes a moment). If jsDelivr can't
// be reached, popups are still blocked, and Brewser tries again later.
export function loadList() {
  var urls = (__TEST__ && window.__brewserListUrls) || LIST_URLS;
  var done = false;
  for (var i = 0; i < urls.length && !done; i++) {
    fetchList(urls[i], true, function (text) {
      done = useData(text);
    });
  }
  if (done) return;
  setTimeout(function retry() {
    fetchList(urls[0], false, function (text) {
      if (!useData(text)) setTimeout(retry, 30000);
    });
  }, 10000);
}

// Number of ad servers in the table (0 until it is loaded).
export function listSize() {
  load();
  return entries;
}

function u32At(i) {
  var o = i * 5;
  return (
    ((table.charCodeAt(o) << 24) >>> 0) +
    (table.charCodeAt(o + 1) << 16) +
    (table.charCodeAt(o + 2) << 8) +
    table.charCodeAt(o + 3)
  );
}

function inTable(name) {
  var h = hash1(name);
  var lo = 0;
  var hi = entries - 1;
  while (lo <= hi) {
    var mid = (lo + hi) >>> 1;
    var v = u32At(mid);
    if (v < h) lo = mid + 1;
    else if (v > h) hi = mid - 1;
    else {
      var c = hash2(name);
      var i = mid;
      while (i > 0 && u32At(i - 1) === h) i--;
      for (; i < entries && u32At(i) === h; i++) {
        if (table.charCodeAt(i * 5 + 4) === c) return true;
      }
      return false;
    }
  }
  return false;
}

function isAllowed(host) {
  for (var i = 0; i < ALWAYS_ALLOWED.length; i++) {
    var a = ALWAYS_ALLOWED[i];
    if (host === a || endsWith(host, '.' + a)) return true;
  }
  return false;
}

function endsWith(s, suffix) {
  return s.length >= suffix.length && s.lastIndexOf(suffix) === s.length - suffix.length;
}

// True when the host, or any parent domain of it, is a listed ad server.
export function isAdHost(host) {
  if (!host) return false;
  host = host.toLowerCase();
  var hit = cache[host];
  if (hit !== undefined) return hit;
  load();
  var result = false;
  if (!isAllowed(host)) {
    var name = host;
    while (name.indexOf('.') !== -1) {
      if (inTable(name)) {
        result = true;
        break;
      }
      name = name.slice(name.indexOf('.') + 1);
    }
  }
  if (cacheSize > 2000) {
    cache = Object.create(null);
    cacheSize = 0;
  }
  cache[host] = result;
  cacheSize++;
  return result;
}

var parser = null;

// Host of an absolute or relative URL, '' when it has none (data:, blob:, ...).
export function hostOf(url) {
  if (!url) return '';
  url = String(url);
  var m = /^\s*(?:https?:|wss?:)?\/\/([^/?#:@]*@)?([^/?#:]+)/i.exec(url);
  if (m) return m[2].toLowerCase();
  if (/^\s*[a-z][a-z0-9+.-]*:/i.test(url)) return '';
  // Relative URL: same host as the document.
  if (!parser) parser = document.createElement('a');
  parser.href = url;
  return (parser.hostname || '').toLowerCase();
}

export function isAdUrl(url) {
  return isAdHost(hostOf(url));
}

// Rough "same site" check: compares the last two labels (three for
// two-letter second-level domains such as example.co.uk).
export function siteOf(host) {
  if (!host) return '';
  var parts = host.split('.');
  if (parts.length <= 2) return host;
  var n = parts[parts.length - 2].length <= 3 && parts[parts.length - 1].length === 2 ? 3 : 2;
  return parts.slice(-n).join('.');
}

export function sameSite(a, b) {
  return siteOf(a) === siteOf(b);
}
