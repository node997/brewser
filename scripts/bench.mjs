// Measures what Brewser costs a page on a slow TV, for each block-list size.
//
// Chromium's CPU is throttled (default 6x, roughly a 2017-2019 Samsung TV) and
// the script is injected the way TizenBrew does it. Reported per tier:
//   inject: time to compile and run the whole script in a fresh page
//   first lookup: first ad-server check (decodes the list)
//   per lookup: average over 2,000 checks of different hosts
//
// Usage: node scripts/bench.mjs [--throttle=6]
// Leaves src/blocklist-data.js on the tier it found.

import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataFile = path.join(root, 'src', 'blocklist-data.js');
const throttleArg = process.argv.find((a) => a.startsWith('--throttle='));
const throttle = throttleArg ? Number(throttleArg.split('=')[1]) : 6;

const original = /tier "(\w+)"/.exec(fs.readFileSync(dataFile, 'utf8'))[1];
const run = (cmd) => execSync(cmd, { cwd: root, stdio: 'pipe' });

function buildTier(tier) {
  run(`node scripts/build-blocklist.mjs --tier=${tier}`);
  run('npx rollup -c --environment BREWSER_TEST');
  return fs.readFileSync(path.join(root, 'dist-test', 'userScript.js'), 'utf8');
}

const PAGE = '<!DOCTYPE html><html><head><title>bench</title></head><body><p>bench</p></body></html>';

async function measure(browser, bundle) {
  const page = await browser.newPage();
  await page.route('**/*', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: PAGE }));
  await page.goto('http://bench.test/');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  const t0 = performance.now();
  await cdp.send('Runtime.evaluate', { expression: bundle });
  const inject = performance.now() - t0;
  await page.waitForFunction(() => window.__brewserTest);
  const r = await page.evaluate(() => {
    const look = window.__brewserTest.isAdHost;
    let t = performance.now();
    look('first.example.com');
    const first = performance.now() - t;
    const hosts = [];
    for (let i = 0; i < 2000; i++) hosts.push('cdn' + i + '.site' + (i % 97) + '.example.com');
    t = performance.now();
    let hits = 0;
    for (const h of hosts) if (look(h)) hits++;
    return { first, per: (performance.now() - t) / hosts.length, hits, size: window.__brewserTest.listSize };
  });
  await page.close();
  return { inject, ...r };
}

const browser = await chromium.launch();
const results = {};
try {
  for (const tier of ['small', 'full']) {
    const bundle = buildTier(tier);
    // Warm-up run, then the median of five.
    await measure(browser, bundle);
    const runs = [];
    for (let i = 0; i < 5; i++) runs.push(await measure(browser, bundle));
    const med = (k) => runs.map((r) => r[k]).sort((a, b) => a - b)[2];
    results[tier] = {
      domains: runs[0].size,
      scriptKB: Math.round(bundle.length / 1024),
      injectMs: +med('inject').toFixed(1),
      firstLookupMs: +med('first').toFixed(2),
      perLookupUs: +(med('per') * 1000).toFixed(1),
      falseHits: runs[0].hits
    };
  }
} finally {
  await browser.close();
  buildTier(original);
  run('npx rollup -c');
}

console.log(`CPU throttled ${throttle}x. Medians of 5 runs.`);
console.table(results);
