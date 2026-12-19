// Looks hosts up in the generated ad-server table without unpacking it:
// the table is a base64 string of sorted 5-byte entries (4-byte FNV-1a hash,
// 1-byte check hash). atob() is native and fast, and a binary search reads the
// decoded string directly, so a page pays almost nothing per load.

import { DATA } from './blocklist-data';
import { ALWAYS_ALLOWED } from './config';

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
