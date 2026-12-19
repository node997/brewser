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
import { siteBlockingOn } from './settings';
import { COUNT } from './blocklist-data';
import { isAdHost } from './blocklist';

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
        listSize: COUNT,
        isAdHost: isAdHost
      };
    }
  });
}

(function () {
  if (alreadyRunning() || !supported()) return;
  try {
    messaging.start();
    blocker.init(isTop ? siteBlockingOn() : true);
    pointer.init();
    video.init();
    if (isTop) startTop();
    else keys.init();
  } catch (e) {
    if (window.console && console.error) console.error('Brewser failed to start', e);
  }
})();
