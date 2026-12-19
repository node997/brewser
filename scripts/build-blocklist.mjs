// Builds src/blocklist-data.js from EasyList's ad-server lists.
//
// Only whole-domain rules (||example.com^) are kept. Each domain is stored as a
// 5-byte hash (32-bit FNV-1a + 8-bit check byte), sorted, so the TV can look a
// host up with a binary search and never has to build a big table per page.
//
// Usage: node scripts/build-blocklist.mjs [--tier=small|full]
//   small: EasyList popup ad servers only (popup/redirect networks).
//   full:  popup ad servers + all EasyList ad servers.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hash1, hash2 } from './hash.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cacheDir = path.join(root, 'scripts', '.cache');
const outFile = path.join(root, 'src', 'blocklist-data.js');

const SOURCES = {
  popup: 'https://raw.githubusercontent.com/easylist/easylist/master/easylist/easylist_adservers_popup.txt',
  adservers: 'https://raw.githubusercontent.com/easylist/easylist/master/easylist/easylist_adservers.txt'
};

const tierArg = process.argv.find((a) => a.startsWith('--tier='));
const tier = tierArg ? tierArg.slice('--tier='.length) : 'full';
if (tier !== 'small' && tier !== 'full') {
  console.error('Unknown tier: ' + tier);
  process.exit(1);
}

// Rule options that still mean "this whole domain serves ads".
const OK_OPTIONS = new Set([
  'third-party', '3p', 'script', 'image', 'subdocument', 'frame', 'popup',
  'xmlhttprequest', 'xhr', 'document', 'doc', 'all', 'media', 'object',
  'ping', 'other', 'websocket', 'important'
]);

async function load(name) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const cached = path.join(cacheDir, name + '.txt');
  try {
    const res = await fetch(SOURCES[name]);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = await res.text();
    fs.writeFileSync(cached, text);
    return text;
  } catch (e) {
    if (fs.existsSync(cached)) {
      console.warn(`Could not download ${name} (${e.message}); using cached copy.`);
      return fs.readFileSync(cached, 'utf8');
    }
    throw e;
  }
}

function parse(text, domains, exceptions) {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === '!' || line[0] === '[') continue;
    const exception = line.startsWith('@@');
    const rule = exception ? line.slice(2) : line;
    const m = /^\|\|([a-z0-9.-]+)\^(?:\$(.*))?$/.exec(rule);
    if (!m) continue;
    const host = m[1].replace(/\.$/, '');
    if (!host.includes('.')) continue;
    if (exception) {
      exceptions.add(host);
      continue;
    }
    if (m[2]) {
      const opts = m[2].split(',');
      if (!opts.every((o) => OK_OPTIONS.has(o))) continue;
    }
    domains.add(host);
  }
}

function hasListedParent(host, set) {
  let i = host.indexOf('.');
  while (i !== -1) {
    const parent = host.slice(i + 1);
    if (!parent.includes('.')) return false;
    if (set.has(parent)) return true;
    i = host.indexOf('.', i + 1);
  }
  return false;
}

const names = tier === 'small' ? ['popup'] : ['popup', 'adservers'];
const domains = new Set();
const exceptions = new Set();
for (const name of names) parse(await load(name), domains, exceptions);
for (const host of exceptions) domains.delete(host);

// Drop subdomains whose parent is already listed: the TV checks parents anyway.
const list = [...domains].filter((h) => !hasListedParent(h, domains)).sort();

const entries = list.map((h) => [hash1(h), hash2(h)]);
entries.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const buf = Buffer.alloc(entries.length * 5);
entries.forEach(([h1, h2], i) => {
  buf.writeUInt32BE(h1, i * 5);
  buf.writeUInt8(h2, i * 5 + 4);
});

const today = new Date().toISOString().slice(0, 10);
const out = `// GENERATED FILE - do not edit. Rebuild with: npm run blocklist
// Source: EasyList (https://easylist.to), downloaded ${today}, tier "${tier}".
// EasyList is dual licensed under GPL-3.0-or-later and CC BY-SA 3.0 or later;
// see THIRD_PARTY_NOTICES.md. Only hashes of whole-domain rules are stored.
export var COUNT = ${entries.length};
export var DATA = "${buf.toString('base64')}";
`;
fs.writeFileSync(outFile, out);
console.log(`Wrote ${entries.length} domains (${tier}) to ${path.relative(root, outFile)} (${(out.length / 1024).toFixed(0)} KB)`);
