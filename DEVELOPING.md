# Developing Brewser

How Brewser is built, tested and released. For what it does and how to use
it, see the [README](README.md).

## How it runs

Brewser is a TizenBrew *site modification* module (`packageType: "mods"`).
TizenBrew opens `websiteURL` (the home page in `docs/`, served by GitHub Pages)
and evaluates `dist/userScript.js` in every page and frame the TV loads after
that (DevTools `Runtime.evaluate` on every new execution context). The top
frame draws the cursor and menu, and every frame runs the ad blocker. The
frames talk to each other with `postMessage`.

TizenBrew sends `dist/userScript.js` to the TV again for every page and frame,
and only once the page has started, so the file is kept small (about 55 KB):
the bigger it is, the more of the page's own scripts run before Brewser does.
Brewser loads the rest from jsDelivr, from the same version tag (with GitHub
itself as a fallback when jsDelivr answers "too many requests"):

- `dist/blocklist.txt`: the ad-server table, loaded as Brewser starts.
- `dist/lower.js`: the TV fix's script rewriter (Sucrase), loaded only on
  pages that need it. Babel is loaded from jsDelivr for the rare scripts
  Sucrase can't handle.

Because Brewser loads these files from the release tag, **the tag must exist**
before anyone installs that version.

## The ad blocker

- Elements and requests to listed ad servers are stopped: DOM insertion hooks,
  a `MutationObserver` for parser-inserted elements, and wrappers on `fetch`,
  XHR and `sendBeacon`.
- `window.open` is replaced, also in same-origin frames. Links with a target
  open in the same screen, but only for the user's own clicks. This and the
  click-trap removal stay on when the user allows ads on a site.
- Invisible full-screen layers that catch the first click are removed before
  Brewser clicks.
- If a click was caught by an ad (a blocked popup or ad link) that then got
  out of the way, Brewser clicks again at the same spot, so one press reaches
  the page.
- Every frame gets the `autoplay` and `fullscreen` permissions before it
  loads, so players embedded from other sites can start with sound: the
  remote's key presses land on the top page. A frame that had already started
  loading is reloaded once.

"Ads allowed" is stored in the site's session storage, so it ends when
TizenBrew restarts. Settings from 1.0.4 and older are removed on start.

## The TV fix (older engines)

Old engines can't parse newer JavaScript (`?.`, `??`, `catch {}`, class
fields, …), so a script using it never runs. `src/compat/` handles that:

- `polyfills.js` adds missing built-ins in every frame (`flat`,
  `fromEntries`, `replaceAll`, `allSettled`, `globalThis`, `AbortController`,
  `ResizeObserver` and others).
- `scripts.js` watches for parse errors. A script counts as too new only if
  the rewriter can turn it into one the engine reads. That rules out scripts
  that fail in every browser, such as ES modules loaded as plain scripts.
- When a page has such a script, Brewser remembers the site
  (`brewser.tvfix2` in local storage) and reloads the page once. From then on
  it holds the site's classic scripts and runs them itself, in order,
  rewriting the ones the engine can't read. It keeps these working:
  `document.currentScript`, `document.write`, `onload` handlers and late
  `DOMContentLoaded`/`load` listeners.
- If Brewser started too late to hold the scripts, it re-runs them in place,
  from the first unreadable one. If that clashes with names left by the first
  run, it reloads once.

## Diagnostics

The menu's grey "check line" (`src/diag.js`) shows:
- the version and the last keys received;
- the cursor position and the screen size the TV reports;
- what the TV fix did;
- player errors (console messages like `JW Player Error 232403`);
- clock corrections.

`src/clock.js` compares the TV's clock with the site's server once per site
and session. If it is more than 90 seconds off, it corrects the time pages
see, because some players build short-lived stream tokens from the device
clock.

## Building and testing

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
- `test/`: Playwright tests.
  - They inject the script the way TizenBrew does, into every new context, isolated worlds included.
  - They run it against fake sites with popup and overlay tricks.
  - Video autoplay is allowed only after user interaction (desktop Chrome's rule).
  - The TV fix tests make the browser pretend to be an old engine, and use real players (Plyr, ArtPlayer).

## Release

1. Bump `version` in `package.json`.
2. Run `npm test`.
3. Commit `dist/`.
4. Merge to `main`.
5. Publish a GitHub release with the tag `vX.Y.Z`.
