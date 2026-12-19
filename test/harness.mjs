// Test harness: loads Brewser into Chromium exactly the way TizenBrew does
// (Runtime.evaluate in every new execution context over the DevTools
// protocol) and serves fake sites from test/fixtures for every request.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = path.join(root, 'test', 'fixtures');
const bundlePath = path.join(root, 'dist-test', 'userScript.js');

export const HOME = 'https://node997.github.io/brewser/';
export const AD_HOSTS = ['popads.net', 'cdn.exoclick.com'];

export const KEYS = {
  LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009,
  PLAY_PAUSE: 10252, FAST_FORWARD: 417, REWIND: 412,
  CHANNEL_UP: 427, CHANNEL_DOWN: 428
};

const KEY_NAMES = { 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 13: 'Enter' };

const TYPES = {
  '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png',
  '.webm': 'video/webm', '.css': 'text/css', '.txt': 'text/plain'
};

function fileFor(url) {
  const u = new URL(url);
  let dir = null;
  let rel = u.pathname;
  if (u.hostname === 'site.test') dir = path.join(fixtures, 'site');
  else if (u.hostname === 'other.test') dir = path.join(fixtures, 'other');
  else if (u.hostname === 'player.test') dir = path.join(fixtures, 'player');
  else if (u.hostname === 'stream.test') dir = path.join(fixtures, 'stream');
  else if (u.hostname === 'tvfix.test') dir = path.join(fixtures, 'tvfix');
  else if (u.hostname === 'cdn.test') {
    // Real players from npm, as sites load them from a CDN.
    const m = /^\/(plyr|artplayer)\/(.+)$/.exec(rel);
    if (!m) return null;
    dir = path.join(root, 'node_modules', m[1], 'dist');
    rel = '/' + m[2];
  } else if (u.hostname === 'cdn.jsdelivr.net' && /^\/gh\/node997\/brewser(@[^/]+)?\/dist\/(lower\.js|blocklist\.txt)$/.test(rel)) {
    // Brewser's own files that the TV loads from jsDelivr: the script fixer
    // and the ad-server table.
    dir = path.join(root, 'dist-test');
    rel = '/' + rel.split('/').pop();
  }
  else if (u.hostname === 'embed.test') dir = path.join(fixtures, 'embed');
  else if (u.hostname === 'html.duckduckgo.com') {
    dir = path.join(fixtures, 'ddg');
    rel = '/';
  } else if (u.hostname === 'node997.github.io' && rel.startsWith('/brewser/')) {
    dir = path.join(root, 'docs');
    rel = rel.slice('/brewser'.length);
  } else if (AD_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith('.' + h))) {
    dir = path.join(fixtures, 'ad');
    rel = rel.endsWith('.js') ? '/ad.js' : '/ad.js';
  }
  if (!dir) return null;
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(dir, rel);
  return file.startsWith(dir) && fs.existsSync(file) ? file : null;
}

// opts.isolated: run frames from other sites in their own processes, as
// some browsers do. TizenBrew (like this harness) then can't reach them.
export async function launch(opts = {}) {
  const args = [
    // Video with sound only starts after the user interacted with the page,
    // as in desktop Chrome: the strictest rule a TV could have.
    '--autoplay-policy=document-user-activation-required'
  ];
  if (opts.isolated) args.push('--site-per-process');
  // A TV runs every frame in one process; so must the test.
  else args.push('--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process');
  return chromium.launch({ args });
}

// opts.prelude: code run just before Brewser in every page and frame (for
// example to make Brewser treat this browser as an old TV engine).
export async function open(browser, url, opts = {}) {
  const bundle = (opts.prelude ? opts.prelude + ';\n' : '') + fs.readFileSync(bundlePath, 'utf8');
  const context = await browser.newContext({
    viewport: opts.viewport || { width: 1920, height: 1080 },
    deviceScaleFactor: opts.scale || 1
  });
  const requests = [];
  const errors = [];
  await context.route('**/*', async (route) => {
    const reqUrl = route.request().url();
    requests.push(reqUrl);
    if (reqUrl.indexOf('brewser-clock=') !== -1) {
      // Brewser's clock check: answer with the server time the test wants
      // (opts.clockSkewMs ahead of this machine).
      return route.fulfill({ status: 404, headers: { date: new Date(Date.now() + (opts.clockSkewMs || 0)).toUTCString() }, body: '' });
    }
    const file = fileFor(reqUrl);
    if (!file) return route.abort();
    if (reqUrl.endsWith('/slow.js')) await new Promise((r) => setTimeout(r, 300));
    // Scripts from the network take a moment on a TV too; without it the
    // page could run them all before Brewser starts.
    else if (/^http:\/\/(tvfix|cdn)\.test\/.*\.js$/.test(reqUrl)) await new Promise((r) => setTimeout(r, 60));
    return route.fulfill({
      status: 200,
      contentType: TYPES[path.extname(file)] || 'text/plain',
      body: fs.readFileSync(file)
    });
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  const cdp = await context.newCDPSession(page);
  await cdp.send('Runtime.enable');
  cdp.on('Runtime.executionContextCreated', ({ context: ctx }) => {
    // Exactly like TizenBrew: every context, isolated worlds included
    // (Playwright's own world stands in for any extra world on a TV).
    cdp.send('Runtime.evaluate', { expression: bundle, contextId: ctx.id }).catch(() => {});
  });
  const t = { context, page, cdp, requests, errors };
  if (url) await goto(t, url);
  return t;
}

export async function goto(t, url) {
  await t.page.goto(url);
  await ready(t);
}

export async function ready(t) {
  await t.page.waitForFunction(() => window.__brewserTest && window.__brewserTest.menu, null, { timeout: 5000 });
}

export async function keyDown(t, code) {
  await t.cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    windowsVirtualKeyCode: code,
    nativeVirtualKeyCode: code,
    key: KEY_NAMES[code] || 'Unidentified'
  });
}

export async function keyUp(t, code) {
  await t.cdp.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    windowsVirtualKeyCode: code,
    nativeVirtualKeyCode: code,
    key: KEY_NAMES[code] || 'Unidentified'
  });
}

export async function press(t, code, holdMs) {
  await keyDown(t, code);
  if (holdMs) await sleep(holdMs);
  await keyUp(t, code);
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

// Moves Brewser's cursor straight to a point (test builds only).
export async function cursorTo(t, x, y) {
  await t.page.evaluate(([x, y]) => window.__brewserTest.cursor.moveTo(x, y), [x, y]);
}

export async function cursorAt(t) {
  return t.page.evaluate(() => window.__brewserTest.cursor.position());
}

export async function menuOpen(t) {
  return t.page.evaluate(() => window.__brewserTest.menu.isOpen());
}

export async function openMenu(t) {
  await press(t, KEYS.ENTER, 800);
}
