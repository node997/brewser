// Brewser: a light, ad-blocking browser for Samsung TVs, run by TizenBrew.
//
// TizenBrew evaluates this file in every page (and every frame) the TV opens
// after launching the module, so the browser travels with you from site to
// site. The top frame draws the cursor and menu; every frame blocks ads.

import * as messaging from './messaging';
import * as blocker from './blocker';
import * as pointer from './pointer';
import * as video from './video';
import * as ui from './ui';
import * as cursor from './cursor';
import * as menu from './menu';
import * as keys from './keys';
import { siteBlockingOn, clearOld } from './settings';
import { isAdHost, loadList, listSize } from './blocklist';
import * as diag from './diag';
import * as polyfills from './compat/polyfills';
import * as tvfix from './compat/scripts';
import * as clock from './clock';

var isTop = messaging.isTop;

function alreadyRunning() {
  try {
    if (window.__brewserLoaded) return true;
    Object.defineProperty(window, '__brewserLoaded', { value: true });
    return false;
  } catch (e) {
    return true;
  }
}

// TizenBrew runs this file in every script context it is told about, and a
// page can have extra "isolated worlds" next to its own. Those share the page
// but not its variables, so a second copy would draw a second cursor that
// never moves. Copies find each other with a DOM event, which every world
// shares: the copy already running answers by cancelling it.
var CLAIM = '__brewser_claim';

function anotherCopyRunning() {
  try {
    var e = document.createEvent('Event');
    e.initEvent(CLAIM, false, true);
    if (!document.dispatchEvent(e)) return true;
    document.addEventListener(CLAIM, function (ev) {
      ev.preventDefault();
    }, true);
  } catch (err) {
    // Very old engine: assume this is the only copy.
  }
  return false;
}

function supported() {
  var p = location.protocol;
  if (p === 'http:' || p === 'https:') return true;
  // Blank helper frames inside a web page (ad scripts love these).
  return !isTop && (p === 'about:' || p === 'data:' || p === 'blob:');
}

function whenReady(fn) {
  if (document.documentElement) fn();
  else setTimeout(function () {
    whenReady(fn);
  }, 20);
}

function startTop() {
  var lastPopupToast = 0;
  pointer.onClickMissed(function (host) {
    diag.noteEvent("click didn't reach " + host);
    ui.toast("Brewser can't reach inside this player. Hold OK and choose Open player", 5000);
  });
  blocker.onBlocked(function (kind) {
    if (kind !== 'popup' && kind !== 'overlay') return;
    var t = Date.now();
    if (t - lastPopupToast < 4000) return;
    lastPopupToast = t;
    ui.toast(kind === 'popup' ? 'Popup blocked' : 'Hidden click-trap removed');
  });
  whenReady(function () {
    ui.mount();
    cursor.init(menu.show);
    menu.init();
    keys.init();
    if (__TEST__) {
      window.__brewserTest = {
        cursor: cursor,
        menu: menu,
        blocker: blocker.state,
        listSize: listSize(),
        isAdHost: isAdHost,
        diag: diag
      };
    }
  });
}

(function () {
  if (alreadyRunning() || !supported() || anotherCopyRunning()) return;
  try {
    // First, before the page's own scripts: what old TV engines lack.
    polyfills.install();
    clearOld();
    tvfix.init();
    loadList();
    messaging.start();
    clock.init();
    blocker.init(isTop ? siteBlockingOn() : true);
    pointer.init();
    video.init();
    if (isTop) startTop();
    else keys.init();
  } catch (e) {
    diag.noteError('start', e);
  }
})();
