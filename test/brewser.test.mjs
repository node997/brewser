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

async function withPage(url, fn) {
  const t = await open(browser, url);
  try {
    await fn(t);
    assert.deepEqual(t.errors, [], 'page errors');
  } finally {
    await t.context.close();
  }
}

function adRequests(t) {
  return t.requests.filter((u) => AD_HOSTS.some((h) => new URL(u).hostname.endsWith(h)));
}

// Picks a menu button by its position in the row (Back=0 ... Close=7).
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
