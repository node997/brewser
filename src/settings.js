// Per-site settings, kept in the site's own storage on the TV.
//
// "Ads allowed" lasts only until TizenBrew is restarted (session storage),
// so a site can never stay stuck with it. Settings saved by Brewser 1.0.4 and
// older are removed: they could keep a site in a broken state.

var KEY = 'brewser.ads';
var OLD_KEYS = ['brewser.adblock', 'brewser.tvfix'];

function store(kind) {
  try {
    return window[kind];
  } catch (e) {
    return null;
  }
}

export function clearOld() {
  var ls = store('localStorage');
  if (!ls) return;
  for (var i = 0; i < OLD_KEYS.length; i++) {
    try {
      if (ls.getItem(OLD_KEYS[i]) !== null) ls.removeItem(OLD_KEYS[i]);
    } catch (e) {
      // ignore
    }
  }
}

export function siteBlockingOn() {
  var ss = store('sessionStorage');
  try {
    return !ss || ss.getItem(KEY) !== 'allowed';
  } catch (e) {
    return true;
  }
}

export function setSiteBlocking(on) {
  var ss = store('sessionStorage');
  try {
    if (on) ss.removeItem(KEY);
    else ss.setItem(KEY, 'allowed');
  } catch (e) {
    // Storage disabled on this site: the setting lasts until the page reloads.
  }
}
