import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  launch, open, goto, ready, press, keyDown, keyUp, sleep, cursorTo, cursorAt,
  menuOpen, openMenu, KEYS, HOME, AD_HOSTS
} from './harness.mjs';

let browser;
before(async () => {
  browser = await launch();
});
after(async () => {
  await browser.close();
});

async function withPage(url, fn, opts = {}) {
  const t = await open(browser, url, opts);
  try {
    await fn(t);
    if (!opts.allowErrors) assert.deepEqual(t.errors, [], 'page errors');
  } finally {
    await t.context.close();
  }
}

function adRequests(t) {
  return t.requests.filter((u) => AD_HOSTS.some((h) => new URL(u).hostname.endsWith(h)));
}

// Picks a menu button by its position in the row (Back=0 ... Close=7).
// Reads the page without counting as a user action (Playwright's own
// evaluate counts as one, which would hide autoplay problems).
async function quiet(t, expr) {
  const r = await t.cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true });
  return r.result.value;
}

async function waitQuiet(t, expr, ms) {
  const end = Date.now() + (ms || 3000);
  for (;;) {
    if (await quiet(t, expr)) return;
    if (Date.now() > end) throw new Error('timed out waiting for ' + expr);
    await sleep(50);
  }
}

// Puts Brewser's cursor on the middle of an element.
async function aimAt(t, id) {
  await quiet(t, "(function () { var r = document.getElementById('" + id + "').getBoundingClientRect();" +
    'window.__brewserTest.cursor.moveTo(r.left + r.width / 2, r.top + r.height / 2); })()');
}

async function menuPick(t, index) {
  await openMenu(t);
  assert.equal(await menuOpen(t), true, 'menu opens on hold OK');
  for (let i = 0; i < index; i++) await press(t, KEYS.RIGHT);
  await press(t, KEYS.ENTER);
}

test('blocks ad scripts, frames, images, fetch and XHR, but not the site', async () => {
  await withPage('http://site.test/blocking.html', async (t) => {
    await t.page.waitForFunction(() => window.results && window.results.own && results.fetch && results.xhr);
    const r = await t.page.evaluate(() => ({
      adRan: window.adRan || 0,
      siteRan: window.siteRan,
      slowRan: window.slowRan,
      results: window.results
    }));
    assert.equal(r.adRan, 0, 'no ad script ran');
    assert.equal(r.siteRan, true);
    assert.equal(r.slowRan, true);
    assert.deepEqual(r.results, { fetch: 'failed', xhr: 'failed', own: true });
    // Chromium's preload scanner fetches <script src> in the page's own HTML
    // before any page code can intervene; it is stopped from running above.
    // Everything added later must never even be requested.
    assert.deepEqual(adRequests(t), ['http://popads.net/ad.js'], 'only the preloaded script was fetched');
    const blocked = await t.page.evaluate(() => window.__brewserTest.blocker.blocked);
    assert.ok(blocked >= 5, 'blocked count ' + blocked);
  });
});

test('blocks popunders on click and keeps the real click working', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await cursorTo(t, 250, 150);
    await press(t, KEYS.ENTER);
    await sleep(200);
    const r = await t.page.evaluate(() => ({ played: window.played, openResult: window.openResult }));
    assert.equal(r.played, true, 'button got the click');
    assert.equal(r.openResult, 'window', 'popup script was handed a fake window');
    assert.equal(t.context.pages().length, 1, 'no new window');
    assert.equal(t.page.url(), 'http://site.test/popups.html');
    assert.deepEqual(adRequests(t), []);
  });
});

test('script-clicked new-window links are blocked', async () => {
  await withPage('http://site.test/popups.html?auto', async (t) => {
    await sleep(700);
    assert.equal(t.page.url(), 'http://site.test/popups.html?auto');
    assert.equal(t.context.pages().length, 1);
  });
});

test('new-window links you click open in the same screen', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await cursorTo(t, 650, 150);
    await press(t, KEYS.ENTER);
    await t.page.waitForURL('http://site.test/page2.html');
    assert.equal(t.context.pages().length, 1);

    await goto(t, 'http://site.test/popups.html');
    await cursorTo(t, 1050, 150);
    await press(t, KEYS.ENTER);
    await t.page.waitForURL('http://other.test/');
    assert.equal(t.context.pages().length, 1);
  });
});

test('removes an invisible click trap and clicks what is underneath', async () => {
  await withPage('http://site.test/overlay.html', async (t) => {
    await cursorTo(t, 960, 540);
    await press(t, KEYS.ENTER);
    await sleep(300);
    assert.equal(t.page.url(), 'http://site.test/overlay.html', 'trap link not followed');
    assert.equal(await t.page.evaluate(() => window.realClicked), true);
  });
});

test('clicks reach buttons inside a player from another site', async () => {
  await withPage('http://site.test/player.html', async (t) => {
    const frame = t.page.frame({ url: /player\.test/ });
    await frame.waitForFunction(() => window.__brewserLoaded);
    // Frame starts at (200,150); its button is at (100..300, 100..180) inside.
    await cursorTo(t, 200 + 150, 150 + 130);
    await press(t, KEYS.ENTER);
    await frame.waitForFunction(() => window.clicked === true, null, { timeout: 2000 });
  });
});

test('media keys control the video inside the player frame', async () => {
  await withPage('http://site.test/player.html', async (t) => {
    const frame = t.page.frame({ url: /player\.test/ });
    await frame.waitForFunction(() => window.__brewserLoaded);
    await press(t, KEYS.PLAY_PAUSE);
    await press(t, KEYS.FAST_FORWARD);
    await frame.waitForFunction(() => window.calls.length >= 2);
    assert.deepEqual(await frame.evaluate(() => window.calls), ['play', 'seek:40']);
  });
});

test('Fill screen puts the player full screen and Back leaves it', async () => {
  await withPage('http://site.test/player.html', async (t) => {
    const frame = t.page.frame({ url: /player\.test/ });
    await frame.waitForFunction(() => window.__brewserLoaded);
    await menuPick(t, 6);
    await t.page.waitForFunction(() => document.fullscreenElement && document.fullscreenElement.id === 'player');
    await frame.waitForFunction(() => document.getElementById('v').className.indexOf('__brewser_fill') !== -1);
    // OK pauses/plays while full screen.
    await press(t, KEYS.ENTER);
    await frame.waitForFunction(() => window.calls.indexOf('play') !== -1);
    await press(t, KEYS.BACK);
    await t.page.waitForFunction(() => !document.fullscreenElement);
    await frame.waitForFunction(() => document.getElementById('v').className.indexOf('__brewser_fill') === -1);
    assert.equal(t.page.url(), 'http://site.test/player.html', 'Back left full screen, not the page');
  });
});

test('hold OK opens the menu; the address bar searches DuckDuckGo; Back returns', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await openMenu(t);
    assert.equal(await menuOpen(t), true);
    await press(t, KEYS.UP);
    await press(t, KEYS.ENTER);
    await t.page.keyboard.type('cats and dogs');
    await press(t, KEYS.ENTER);
    await t.page.waitForURL('https://html.duckduckgo.com/html/?q=cats%20and%20dogs');
    await ready(t);
    await press(t, KEYS.BACK);
    await t.page.waitForURL('http://site.test/popups.html');
  });
});

test('typing an address in the menu opens the site', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await openMenu(t);
    await press(t, KEYS.UP);
    await press(t, KEYS.ENTER);
    await t.page.keyboard.type('other.test');
    await press(t, KEYS.ENTER);
    await t.page.waitForURL('https://other.test/');
  });
});

test('Back closes the menu without leaving the page', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await openMenu(t);
    await press(t, KEYS.BACK);
    assert.equal(await menuOpen(t), false);
    assert.equal(t.page.url(), 'http://site.test/popups.html');
  });
});

test('Add to Home puts the site on the home page, and Edit removes it', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await menuPick(t, 4);
    await t.page.waitForURL(HOME);
    await ready(t);
    await t.page.waitForSelector('#grid .tile');
    const tiles = await t.page.$$eval('#grid .tile', (els) => els.map((e) => [e.href, e.querySelector('.name').textContent]));
    assert.deepEqual(tiles, [['http://site.test/popups.html', 'Popup test']]);

    // Edit, then click the tile with the remote to remove it.
    const edit = await t.page.$eval('#edit', (e) => { const r = e.getBoundingClientRect(); return [r.left + 10, r.top + 10]; });
    await cursorTo(t, edit[0], edit[1]);
    await press(t, KEYS.ENTER);
    const tile = await t.page.$eval('#grid .tile', (e) => { const r = e.getBoundingClientRect(); return [r.left + 20, r.top + 20]; });
    await cursorTo(t, tile[0], tile[1]);
    await press(t, KEYS.ENTER);
    await t.page.waitForSelector('#grid .empty');
    assert.equal(t.page.url(), HOME);
  });
});

test('the home page search box works with the remote', async () => {
  await withPage(HOME, async (t) => {
    const box = await t.page.$eval('#q', (e) => { const r = e.getBoundingClientRect(); return [r.left + 40, r.top + 20]; });
    await cursorTo(t, box[0], box[1]);
    await press(t, KEYS.ENTER);
    assert.equal(await t.page.evaluate(() => document.activeElement.id), 'q', 'search box focused for the TV keyboard');
    await t.page.keyboard.type('tv shows');
    await press(t, 65376); // TV keyboard "Done"
    await t.page.waitForURL(/html\.duckduckgo\.com\/html\/\?q=tv\+shows/);
  });
});

test('ad blocking can be turned off for one site', async () => {
  await withPage('http://site.test/blocking.html', async (t) => {
    await menuPick(t, 5);
    await t.page.waitForFunction(() => window.adRan >= 1, null, { timeout: 5000 });
    await ready(t);
    await t.page.waitForFunction(() => window.results && results.fetch);
    assert.equal(await t.page.evaluate(() => window.results.fetch), 'loaded');
    // ...and back on again.
    await menuPick(t, 5);
    await t.page.waitForFunction(() => window.results && results.fetch === 'failed', null, { timeout: 5000 });
    assert.equal(await t.page.evaluate(() => window.adRan || 0), 0);
  });
});

test('arrows move the cursor, holding speeds it up', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    const a = await cursorAt(t);
    await press(t, KEYS.RIGHT);
    const b = await cursorAt(t);
    const tap = b.x - a.x;
    assert.ok(tap >= 10 && tap <= 40, 'a tap moves a little: ' + tap);
    await press(t, KEYS.LEFT, 1000);
    const c = await cursorAt(t);
    const hold = b.x - c.x;
    assert.ok(hold > 300, 'a one-second hold moves far: ' + hold);
    assert.equal(c.y, a.y);
  });
});

test('pushing the cursor at the bottom scrolls; CH up/down scroll a screen', async () => {
  await withPage('http://site.test/long.html', async (t) => {
    await cursorTo(t, 960, 1079);
    await press(t, KEYS.DOWN, 600);
    const y1 = await t.page.evaluate(() => window.pageYOffset);
    assert.ok(y1 > 100, 'edge push scrolled: ' + y1);
    await press(t, KEYS.CHANNEL_DOWN);
    const y2 = await t.page.evaluate(() => window.pageYOffset);
    assert.ok(y2 - y1 > 800, 'CH down scrolled a screen: ' + (y2 - y1));
    await press(t, KEYS.CHANNEL_UP);
    const y3 = await t.page.evaluate(() => window.pageYOffset);
    assert.ok(y2 - y3 > 800);
  });
});

test('pushing up at the top of the page opens the menu', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await cursorTo(t, 960, 0);
    await keyDown(t, KEYS.UP);
    await sleep(900);
    await keyUp(t, KEYS.UP);
    assert.equal(await menuOpen(t), true);
  });
});

test('loads once per page even when injected twice', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    const bundle = await import('node:fs').then((fs) => fs.readFileSync(new URL('../dist-test/userScript.js', import.meta.url), 'utf8'));
    await t.page.evaluate(bundle);
    const hosts = await t.page.evaluate(() => document.getElementsByTagName('brewser-ui').length);
    assert.equal(hosts, 1);
  });
});

// TV web apps run full screen. If the page reports a full-screen element
// that Brewser didn't create, the remote must still drive the cursor.
test('page already full screen (as on a TV): arrows move the cursor and OK clicks', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await t.cdp.send('Runtime.evaluate', { expression: 'document.documentElement.requestFullscreen()', userGesture: true, awaitPromise: true });
    await t.page.waitForFunction(() => !!document.fullscreenElement);
    const a = await cursorAt(t);
    await press(t, KEYS.RIGHT, 600);
    const b = await cursorAt(t);
    assert.ok(b.x - a.x > 100, 'cursor moved: ' + (b.x - a.x));
    await cursorTo(t, 250, 150);
    await press(t, KEYS.ENTER);
    await t.page.waitForFunction(() => window.played === true, null, { timeout: 2000 });
  });
});

// Some remotes repeat a held button as separate press/release pairs.
test('held button sent as repeated press/release pairs still moves the cursor far', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    const a = await cursorAt(t);
    for (let i = 0; i < 10; i++) {
      await keyDown(t, KEYS.RIGHT);
      await sleep(10);
      await keyUp(t, KEYS.RIGHT);
      await sleep(90);
    }
    const b = await cursorAt(t);
    assert.ok(b.x - a.x > 300, 'one second of repeats moved: ' + (b.x - a.x));
  });
});

test("a site's own full-screen player still gets the video keys", async () => {
  await withPage('http://site.test/player.html', async (t) => {
    const frame = t.page.frame({ url: /player\.test/ });
    await frame.waitForFunction(() => window.__brewserLoaded);
    await t.cdp.send('Runtime.evaluate', { expression: "document.getElementById('player').requestFullscreen()", userGesture: true, awaitPromise: true });
    await t.page.waitForFunction(() => document.fullscreenElement && document.fullscreenElement.id === 'player');
    const a = await cursorAt(t);
    await press(t, KEYS.RIGHT);
    await frame.waitForFunction(() => window.calls.length >= 1);
    assert.deepEqual(await frame.evaluate(() => window.calls), ['seek:40']);
    assert.deepEqual(await cursorAt(t), a, 'cursor stayed put');
  });
});

// If the TV loses the release of a button, the cursor must not run away.
test('a lost key release stops the cursor instead of running away', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await cursorTo(t, 100, 540);
    await keyDown(t, KEYS.RIGHT); // no repeats, no release
    await sleep(1800);
    const a = await cursorAt(t);
    await sleep(500);
    const b = await cursorAt(t);
    assert.ok(a.x > 200, 'it moved while held: ' + a.x);
    assert.equal(b.x, a.x, 'then stopped');
    await keyUp(t, KEYS.RIGHT);
    // The next press is a fresh, small step.
    await press(t, KEYS.RIGHT);
    await sleep(100);
    const c = await cursorAt(t);
    assert.ok(c.x - b.x >= 10 && c.x - b.x < 40, 'fresh tap: ' + (c.x - b.x));
  });
});

test('the menu shows the version and the last keys, for reporting problems', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await press(t, KEYS.RIGHT);
    for (let i = 0; i < 3; i++) await keyDown(t, KEYS.DOWN); // a held button repeating
    await keyUp(t, KEYS.DOWN);
    const line = await t.page.evaluate(() => window.__brewserTest.diag.summary());
    assert.match(line, /^Brewser \d+\.\d+\.\d+ /);
    assert.match(line, /39\u2193 39\u2191 40\u2193\u00d73 40\u2191/);
  });
});

test('the cursor is drawn on screen, with its tip where it points', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await cursorTo(t, 700, 600);
    await press(t, KEYS.RIGHT);
    await sleep(100);
    const p = await cursorAt(t);
    const clip = { x: Math.round(p.x) - 6, y: Math.round(p.y) - 6, width: 60, height: 60 };
    const shown = await t.page.screenshot({ clip });
    await t.page.evaluate(() => window.__brewserTest.cursor.setHidden(true));
    const gone = await t.page.screenshot({ clip });
    assert.ok(!shown.equals(gone), 'cursor pixels are on screen');
    const line = await t.page.evaluate(() => {
      window.__brewserTest.cursor.setHidden(false);
      return window.__brewserTest.cursor.describe();
    });
    const m = line.match(/drawn (-?\d+),(-?\d+) (\d+)x(\d+)/);
    assert.ok(m, line);
    const [left, top, w] = m.slice(1).map(Number);
    assert.ok(w >= 40 && w <= 50, 'about 4% of the screen tall: ' + w);
    assert.ok(Math.abs(left + w * 4 / 24 - p.x) <= 2 && Math.abs(top + w * 2.5 / 24 - p.y) <= 2, 'tip at the point: ' + line);
  });
});

// Some TVs show less of the page than the window size says. The cursor must
// stay in the part you can see.
test('the cursor stays in the visible part of the page', async () => {
  await withPage('http://site.test/long.html', async (t) => {
    await t.cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 2 });
    await t.page.waitForFunction(() => window.visualViewport.width < 1000);
    const vv = await t.page.evaluate(() => ({ l: visualViewport.offsetLeft, t: visualViewport.offsetTop, w: visualViewport.width, h: visualViewport.height }));
    await press(t, KEYS.RIGHT, 1500);
    await press(t, KEYS.UP, 1500);
    const p = await cursorAt(t);
    assert.ok(p.x <= vv.l + vv.w - 1 && p.x >= vv.l + vv.w - 2, 'right edge of the visible part: ' + JSON.stringify({ p, vv }));
    assert.ok(p.y >= vv.t && p.y <= vv.t + vv.h - 1, 'inside vertically: ' + JSON.stringify({ p, vv }));
  });
});

// Free streaming sites: the player is a frame from a video host, with a fake
// play button over it and a "first click opens an ad" layer inside it. The
// browser here only allows video with sound after a user action, like
// desktop Chrome. One press of OK must start the video.
for (const [variant, how] of [['', 'in the page'], ['?js', 'added by script'], ['?late', 'written in later']]) {
  test('one press of OK plays a streaming player (' + how + '), past its fake button and ad layer', async () => {
    await withPage('http://stream.test/watch.html' + variant, async (t) => {
      await waitQuiet(t, 'window.playerState && window.playerState.autoplayAllowed === true', 5000);
      await aimAt(t, 'box');
      await press(t, KEYS.ENTER);
      await waitQuiet(t, 'window.playerState.playing', 3000);
      const s = await quiet(t, 'window.playerState');
      assert.equal(s.results, 'playing');
      assert.equal(s.ad, 1, 'the ad layer took the first click');
      assert.equal(await quiet(t, 'window.popunders'), 0, 'no popunder from the site');
      if (variant === '?js') assert.equal(s.loads, 1, 'a frame added by script is not loaded twice');
    });
  });
}

test('a real button is clicked once, even when a popunder fires on the same click', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await aimAt(t, 'play');
    await press(t, KEYS.ENTER);
    await sleep(400);
    assert.equal(await quiet(t, 'window.playClicks'), 1);
    assert.equal(await quiet(t, 'window.openResult'), 'window', 'the popunder was blocked');
  });
});

// Some browsers run frames from other sites in their own processes, where
// TizenBrew can't load Brewser. Then Brewser says so, and Open player opens
// the player as the page itself, where one press plays it.
test("a player Brewser can't reach: a hint, then Open player plays it", async () => {
  const iso = await launch({ isolated: true });
  try {
    const t = await open(iso, 'http://stream.test/watch.html');
    await sleep(500);
    await aimAt(t, 'box');
    await press(t, KEYS.ENTER);
    await waitQuiet(t, "window.__brewserTest.diag.summary().indexOf(\"click didn't reach embed.test\") !== -1", 3000);
    await menuPick(t, 7); // Open player
    await t.page.waitForURL('http://embed.test/e.html');
    await ready(t);
    await aimAt(t, 'controls');
    await press(t, KEYS.ENTER);
    await waitQuiet(t, "(function () { var v = document.getElementById('v'); return !v.paused && v.currentTime > 0; })()", 3000);
    await t.context.close();
  } finally {
    await iso.close();
  }
});

// TV fix: old TVs (a 2019 TV runs Chromium 63) can't read newer JavaScript,
// so many sites and players never start. Here a modern browser pretends to
// be such a TV; the real old engine is checked separately.
const OLD_TV = "window.__brewserForceTvFix = 'on'";
const EXPECTED_ORDER = [
  'inline-1:loading', 'first', 'lib:1', 'lib-onload', 'inline-2:function', 'current:current.js:42',
  'inline-3:shared-const', 'body:true:true'
];

test('TV fix runs the page scripts in order, rewritten, with their events', async () => {
  await withPage(null, async (t) => {
    await goto(t, 'http://tvfix.test/order.html');
    await waitQuiet(t, "window.log && log.indexOf('dyn-onload:true') !== -1 && log.indexOf('onload-prop') !== -1", 5000);
    await sleep(300);
    const log = await quiet(t, 'window.log');
    assert.deepEqual(log.filter((l) => EXPECTED_ORDER.indexOf(l) !== -1), EXPECTED_ORDER, JSON.stringify(log));
    for (const once of ['dcl', 'load', 'onload-prop', 'dyn', 'dyn-onload:true']) {
      assert.equal(log.filter((l) => l === once).length, 1, once + ' once in ' + JSON.stringify(log));
    }
    const line = await quiet(t, 'window.__brewserTest.diag.summary()');
    assert.match(line, /TV fix: rewrote lib\.js/);
  }, { prelude: OLD_TV });
});

test('on a modern engine the TV fix stays out of the way', async () => {
  await withPage('http://tvfix.test/order.html', async (t) => {
    await waitQuiet(t, "window.log && log.indexOf('dyn-onload:true') !== -1", 5000);
    const held = await quiet(t, "document.querySelectorAll('script[type=\"text/brewser-held\"]').length");
    assert.equal(held, 0);
    const log = await quiet(t, 'window.log');
    assert.deepEqual(log.filter((l) => EXPECTED_ORDER.indexOf(l) !== -1), EXPECTED_ORDER);
  });
});

test('the TV fix turns itself on when a page fails, and loads the page once more', async () => {
  await withPage(null, async (t) => {
    await t.page.goto('http://tvfix.test/detect.html');
    await waitQuiet(t, "window.loads === 2 && window.__brewserTest && localStorage.getItem('brewser.tvfix2') === '1'", 8000);
    assert.equal(await quiet(t, 'window.libValue'), 1);
    assert.match(await quiet(t, 'window.__brewserTest.diag.summary()'), /TV fix: rewrote lib\.js/);
  }, { prelude: "window.__brewserForceTvFix = 'detect'; window.__stageParseError = true", allowErrors: true });
});

for (const [name, file, playSelector] of [['Plyr', 'plyr', '.plyr__control--overlaid'], ['ArtPlayer', 'artplayer', '.art-video-player']]) {
  test('TV fix: a page using ' + name + ' starts, and one press plays it', async () => {
    await withPage(null, async (t) => {
      await goto(t, 'http://tvfix.test/' + file + '.html');
      await waitQuiet(t, "window.state === 'ready'", 8000);
      await quiet(t, "(function () { var r = document.querySelector('" + playSelector + "').getBoundingClientRect();" +
        'window.__brewserTest.cursor.moveTo(r.left + r.width / 2, r.top + r.height / 2); })()');
      await press(t, KEYS.ENTER);
      await waitQuiet(t, "window.state === 'playing'", 5000);
      assert.match(await quiet(t, 'window.__brewserTest.diag.summary()'), new RegExp('TV fix: rewrote ' + file + '[.]'));
    }, { prelude: OLD_TV });
  });
}

test('a module script that fails in every browser does not turn the TV fix on', async () => {
  await withPage(null, async (t) => {
    await t.page.goto('http://tvfix.test/module.html');
    await waitQuiet(t, 'window.__brewserTest', 5000);
    await sleep(3000); // time for Brewser to notice the error and check the page
    assert.equal(await quiet(t, "localStorage.getItem('brewser.tvfix2')"), null);
    assert.doesNotMatch(await quiet(t, 'window.__brewserTest.diag.summary()'), /TV fix/);
  }, { prelude: "window.__brewserForceTvFix = 'detect'", allowErrors: true });
});

test('with ads allowed, popups and new windows are still blocked', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await quiet(t, "sessionStorage.setItem('brewser.ads', 'allowed')");
    await t.page.reload();
    await ready(t);
    assert.equal(await quiet(t, 'window.__brewserTest.blocker.on'), false, 'ad blocking is off');
    await aimAt(t, 'play');
    await press(t, KEYS.ENTER);
    await sleep(400);
    assert.equal(await quiet(t, 'window.playClicks'), 1);
    assert.equal(await quiet(t, 'window.openResult'), 'window', 'the popunder got the stand-in window');
    assert.equal(t.context.pages().length, 1, 'no new window');
  });
});

test('settings saved by older Brewser versions are cleared', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    // What 1.0.4 left behind: ads turned off for good, a TV fix flag.
    await quiet(t, "localStorage.setItem('brewser.adblock', 'off'); localStorage.setItem('brewser.tvfix', '1')");
    await t.page.reload();
    await ready(t);
    assert.equal(await quiet(t, "localStorage.getItem('brewser.adblock')"), null);
    assert.equal(await quiet(t, "localStorage.getItem('brewser.tvfix')"), null);
    assert.equal(await quiet(t, 'window.__brewserTest.blocker.on'), true, 'ad blocking is back on');
  });
});

test("a TV clock that is minutes off is corrected for the page", async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await waitQuiet(t, "/TV clock/.test(window.__brewserTest.diag.summary())", 4000);
    const ahead = await quiet(t, 'Date.now()') - Date.now();
    assert.ok(Math.abs(ahead - 10 * 60000) < 3000, 'page time is 10 min ahead: ' + ahead);
    assert.ok(Math.abs(await quiet(t, 'new Date().getTime()') - Date.now() - 10 * 60000) < 3000);
    assert.equal(await quiet(t, 'new Date(0).getTime()'), 0, 'explicit dates are untouched');
    assert.equal(await quiet(t, 'new Date() instanceof Date'), true);
    assert.match(await quiet(t, 'window.__brewserTest.diag.summary()'), /TV clock 10 min slow, corrected/);
  }, { clockSkewMs: 10 * 60000 });
});

test('a TV clock that is only seconds off is left alone', async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await sleep(800);
    assert.ok(Math.abs(await quiet(t, 'Date.now()') - Date.now()) < 2000);
    assert.doesNotMatch(await quiet(t, 'window.__brewserTest.diag.summary()'), /TV clock/);
  }, { clockSkewMs: 20000 });
});

test("the player's error code shows in the menu's check line", async () => {
  await withPage('http://site.test/popups.html', async (t) => {
    await quiet(t, "console.error('JW Player Error 232403. For more information see https://example.invalid')");
    assert.match(await quiet(t, 'window.__brewserTest.diag.summary()'), /player error JW Player Error 232403/);
  });
});
