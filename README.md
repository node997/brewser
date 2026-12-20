# Brewser

An ad-free web browser for Samsung TVs, run through
[TizenBrew](https://github.com/reisxd/TizenBrew). It works with a normal TV
remote.

For YouTube, use [TizenTube](https://github.com/reisxd/TizenTube) instead:
it is made for YouTube and does a better job there.

## What it does

- **Browse with the remote.** The arrow keys move a cursor, OK clicks, and
  holding OK opens Brewser's menu with an address bar.
- **Blocks ads and popups.** Scripts, frames and requests from about 49,000
  known ad servers (from [EasyList](https://easylist.to), the list behind
  uBlock Origin and Brave) are stopped. Popups and new windows are always
  blocked, and invisible layers that catch your first click are removed.
- **Search and a home page.** Type anything in the address bar to search
  DuckDuckGo, and keep your favourite sites on Brewser's home page.
- **Video on web pages.** Play/Pause and ⏪/⏩ on the remote control the video
  on the page, **Fill screen** makes it fill the TV, and videos embedded from
  other sites can start with sound.
- **Helps older TVs.** On older TVs, Brewser rewrites newer website code into
  code the TV can run, so more sites work.

## What Brewser can't do

Your TV's browser engine is fixed by its model year. Samsung doesn't update it,
and Brewser can't replace it: Brewser runs inside that engine. How well modern
sites work therefore depends on the year of your TV:

| TV model year | Browser engine | What to expect |
|---|---|---|
| 2017, 2018 | Chromium 47, 56 | Simple sites work. Many modern sites don't, even with Brewser's fix. |
| 2019, 2020 | Chromium 63, 69 | Many modern sites need Brewser's fix, and some still won't work. |
| 2021, 2022 | Chromium 76, 85 | Most sites work. Some need the fix. |
| 2023 and newer | Chromium 94 and newer | Nearly all sites work without the fix. |

(Engine versions from Samsung's
[web engine specifications](https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html).)

- **The fix can't rescue every site.** It rewrites newer JavaScript and adds
  missing functions, but it can't add newer page styling or video formats the
  engine lacks. It can also only rewrite code it is allowed to read: the
  site's own and code on public CDNs.
- **Some sites refuse old TV browsers.** Some websites and video hosts block
  old browsers on their own servers. A video player may then claim that "your
  ISP may be blocking" it, which is often wrong. Brewser can't get around
  such blocks.
- **Paid streaming services** with copy protection (Netflix, Disney+ and
  similar) don't play.
- **No Bluetooth devices.** Web pages on the TV can't connect to Bluetooth
  sensors, such as a bike's power meter.
- **No tabs or new windows.** Links meant for a new tab open in the same
  screen.
- **No ad blocker catches everything.** Ads served from a site's own servers
  can get through.

On an older TV, if you need a fully modern browser, a streaming stick with an
up-to-date browser, plugged into the TV's HDMI port, is the better tool.

## Install

1. Install [TizenBrew](https://github.com/reisxd/TizenBrew/blob/main/docs/README.md) on your TV.
2. Open TizenBrew and go to **Module Manager → Add GitHub module**.
3. Type `node997/brewser` and confirm.
4. Back on TizenBrew's start screen, open **Brewser**.

## Updating

New versions reach your TV by themselves, within about a day. To update right
away, or to clean up old entries:

1. In TizenBrew's **Module Manager**, select each old Brewser entry and confirm
   removing it.
2. Add `node997/brewser` again, or `node997/brewser@1.0.5` for a specific
   version (the versions are on the
   [Releases](https://github.com/node997/brewser/releases) page).
3. Exit TizenBrew completely and open it again.

## Remote control

| Button | What it does |
|---|---|
| Arrows | Move the cursor. Hold to go faster. Push against the edge of the screen to scroll |
| OK | Click |
| **Hold OK** | Open the menu |
| Back | Previous page (or close the menu, or leave full-screen video) |
| CH ▲ / CH ▼ | Scroll up / down a screen |
| Play/Pause | Play or pause the video on the page |
| ⏪ / ⏩ | Jump 10 seconds back / forward |

Pushing the cursor against the top of a page that is already at the top also
opens the menu. Text fields open the TV's on-screen keyboard; a USB or
Bluetooth keyboard or mouse also works.

**Menu:** arrows move, OK picks, Back closes.

- **Address bar** (press ▲ to reach it): type an address, or anything else to search.
- **Back / Forward / Reload / Home**
- **Add to Home**: puts the current site on your home page. Use **Edit** on the home page to remove sites.
- **Ads: blocked / allowed**: allows ads on the current site until TizenBrew restarts. Popups and new windows stay blocked either way.
- **Fill screen**: makes the page's video fill the screen. OK then plays or pauses, ◀ ▶ jump 10 seconds, and Back leaves full screen.
- **Open player** (on pages with a player from another site): opens just the player, without the page around it.

## When a site doesn't work

Hold OK to open the menu. The grey line at the bottom says what Brewser saw on
that page. The most common notes:

- `TV fix: rewrote …`: normal on older TVs. Brewser rewrote a script so the TV
  can run it.
- `TV fix: … is too new for this TV`, with "Fixing this page for your TV" on
  screen: Brewser turned its fix on for this site and loaded the page once
  more.
- `player error JW Player Error 232403` (or another number ending in 403): the
  site's video server refused your TV. Brewser can't change that; try another
  server on the site, or another device.
- `TV clock … corrected`: your TV's clock is off, and Brewser gives pages the
  right time (some video players need it).
- `click didn't reach …`: Brewser can't reach inside that player. Try
  **Open player** in the menu.

If holding OK does nothing at all, Brewser isn't running on that page: exit
TizenBrew, open it again, and go back to the page.

To report a problem, open an [issue](https://github.com/node997/brewser/issues)
with the grey line and the site's address.

## License

MIT (see `LICENSE`). The ad-server list is derived from EasyList and has its
own license (see `THIRD_PARTY_NOTICES.md`).

Developers: see [DEVELOPING.md](DEVELOPING.md).
