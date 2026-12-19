# Brewser

A light, fast web browser with built-in ad blocking for Samsung TVs, run
through [TizenBrew](https://github.com/reisxd/TizenBrew).

- Moves around any website with a cursor driven by the remote's arrow keys.
- Blocks popups, ad scripts, ad frames and invisible click traps, which are
  the usual tricks on free streaming sites.
- Searches with DuckDuckGo's lightweight results page.
- Has a home page with your own sites.
- Works on every TV TizenBrew supports (Tizen 3.0 / 2017 and newer).

For YouTube, use [TizenTube](https://github.com/reisxd/TizenTube) instead:
it is made for YouTube and does a better job there.

## Install

1. Install [TizenBrew](https://github.com/reisxd/TizenBrew/blob/main/docs/README.md) on your TV.
2. Open TizenBrew and go to **Module Manager → Add GitHub module**.
3. Type `node997/brewser` and confirm.
4. Back on TizenBrew's start screen, open **Brewser**.

Brewser starts on its home page,
[node997.github.io/brewser](https://node997.github.io/brewser/), which is
served by GitHub Pages from the `docs/` folder on `main`.

## Remote control

| Button | What it does |
|---|---|
| Arrows | Move the cursor. Hold to go faster. Push against the screen edge to scroll |
| OK | Click |
| **Hold OK** | Open the menu |
| Back | Previous page (or close the menu, or leave full-screen video). On the home page it returns to TizenBrew |
| CH ▲ / CH ▼ | Scroll up / down a screen |
| Play/Pause | Play or pause the video on the page |
| ⏪ / ⏩ | Jump 10 seconds back / forward |

Pushing the cursor against the top of a page that is already at the top also
opens the menu.

**Menu:** Arrows move, OK picks, Back closes.

- **Address bar** (press ▲ to reach it): type an address, or anything else to search DuckDuckGo.
- **Back / Forward / Reload / Home**
- **Add to Home**: puts the current site on your home page. Use **Edit** on the home page to remove sites.
- **Ads: blocked / allowed**: allows ads on the current site until TizenBrew restarts, then reloads it. Popups and new windows stay blocked either way: on a TV they would take over the app.
- **Fill screen**: makes the page's video fill the screen. In full screen, OK plays/pauses, ◀ ▶ jump 10 seconds, and Back exits.
- **Open player** (on pages with an embedded player): opens the player on its own, without the site around it. Use it if a player doesn't react to the remote.

Text fields open the TV's on-screen keyboard. A USB or Bluetooth keyboard or
mouse also works.

### If the remote doesn't work on a page

Hold OK to open the menu. The grey line at the bottom shows the Brewser
version and the last buttons it received (for example `39↓ 39↑` is Right
pressed and released), where it thinks the cursor is and the screen size the
TV reports, what the TV fix did, the error code of a video player that
failed (for example `JW Player Error 232403`), and any problem it hit. Send
that line along with the site's address when you report a problem.

### A video says "your ISP may be blocking" it

Some players show that for any failure. The error code in the grey line says
what really happened. Many players make a short-lived access token from the
TV's clock, so a TV whose clock is off gets refused: Brewser checks the clock
once per site and, if it is more than 90 seconds off, gives pages the right
time (the grey line then says "TV clock … corrected").

If holding OK does nothing at all on a page, Brewser isn't running there:
restart TizenBrew and open the page again.

## Older TVs: the TV fix

Samsung TVs keep the browser engine they shipped with: a 2019 TV runs
Chromium 63, from 2017. Many sites and video players are now written in newer
JavaScript that such an engine can't read at all, so the player never starts
and its spinner keeps turning, in any browser on that TV.

Brewser fixes that by itself. When a page fails because a script is too new
for the TV, Brewser remembers the site and loads the page once more ("Fixing
this page for your TV"). From then on it runs that site's scripts itself, in
their original order, rewriting the ones the TV can't read. Sites that work
don't change at all, and a script that fails in every browser (a site's own
mistake) doesn't turn the fix on.

It also adds newer built-in functions that old engines lack.

Limits: Brewser can only rewrite scripts it is allowed to read. That covers
the site's own scripts and those from public CDNs, but not scripts another
site serves without permission to read them.

## What the ad blocker does

- Stops scripts, frames, images and requests from about 49,000 known ad servers
  (from [EasyList](https://easylist.to), the list used by uBlock Origin and Brave).
- Blocks every popup and new window a page tries to open by itself.
- Opens links meant for a new tab in the same screen, but only when you clicked them.
- Finds invisible full-screen layers that catch your first click, removes them,
  and clicks what was underneath.
- When a fake play button or a "first click opens an ad" layer catches your
  press, clicks again underneath, so one press reaches the real player.
- Lets players embedded from video sites start with sound. Browsers normally
  only allow that after you interacted with the player itself, and your
  remote's presses land on the page around it.

If a site misbehaves, turn ad blocking off for that site from the menu.

Limits: no blocker catches everything. Ads served from a site's own servers can
get through, and sites can change their tricks. Sites with paid-video copy
protection (Netflix, Disney+ and similar) don't play in a TizenBrew module.

## Updating

TizenBrew loads Brewser from GitHub through the jsDelivr CDN. New versions can
take up to a day to reach your TV because of the CDN's cache. Restart TizenBrew
to pick them up. To get a specific version right away, remove the module and
add it again as `node997/brewser@1.0.5` (with the version you want).

## For developers

Brewser is a TizenBrew *site modification* module (`packageType: "mods"`).
TizenBrew opens `websiteURL` (the home page in `docs/`, served by GitHub Pages)
and evaluates `dist/userScript.js` in every page and frame the TV loads after
that. The top frame draws the cursor and menu, and every frame runs the ad
blocker. The frames talk to each other with `postMessage`.

TizenBrew sends `dist/userScript.js` to the TV again for every page and frame,
and only once the page has started, so the file is kept small (about 50 KB):
the bigger it is, the more of the page's own scripts run before Brewser does.
Brewser loads the rest from jsDelivr, from the same version:

- `dist/blocklist.txt`: the ad-server table, loaded as Brewser starts.
- `dist/lower.js`: the TV fix's script rewriter (Sucrase), loaded only on
  pages that need it. Babel is loaded from jsDelivr for the rare scripts
  Sucrase can't handle.

```bash
npm install
```

```bash
npm test          # builds, checks the output is ES5, runs the browser tests
```

```bash
npm run bench     # cost per page with each block-list size on a throttled CPU
```

```bash
npm run blocklist # refresh src/blocklist-data.js from EasyList
```

- `src/`: module source, bundled by Rollup and compiled by Babel to plain ES5 for 2017 TVs.
- `dist/`: the built files (`userScript.js`, `blocklist.txt`, `lower.js`). They are committed, because jsDelivr serves the repository as-is.
- `docs/`: the home page (GitHub Pages).
- `test/`: Playwright tests. They inject the script the way TizenBrew does (DevTools `Runtime.evaluate` in every new context) and run it against fake sites with popup and overlay tricks, with video autoplay allowed only after user interaction (desktop Chrome's rule). The TV fix tests make the browser pretend to be an old engine, and use real players (Plyr, ArtPlayer).

**Release:** bump `version` in `package.json`, run `npm test`, commit
`dist/`, merge to `main`, and tag `vX.Y.Z`. Brewser loads its other files
from that tag, so the tag must exist.

## License

MIT (see `LICENSE`). The block list is derived from EasyList and has its own
license (see `THIRD_PARTY_NOTICES.md`).
