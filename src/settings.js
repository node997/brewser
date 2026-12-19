// Per-site settings, kept in the site's own storage on the TV.

var KEY = 'brewser.adblock';

export function siteBlockingOn() {
  try {
    return window.localStorage.getItem(KEY) !== 'off';
  } catch (e) {
    return true;
  }
}

export function setSiteBlocking(on) {
  try {
    if (on) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, 'off');
  } catch (e) {
    // Storage disabled on this site: setting lasts until the page reloads.
  }
}
