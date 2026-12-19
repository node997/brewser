// Messages between the copies of Brewser running in a page and its frames.
// TizenBrew injects the same script into every frame, so the top frame can
// pass clicks, video commands and settings down, and frames can report up.

var MARK = '__brewser';
var handlers = Object.create(null);

export var isTop = (function () {
  try {
    return window.top === window;
  } catch (e) {
    return false;
  }
})();

export function send(win, type, data) {
  if (!win) return;
  var msg = {};
  msg[MARK] = 1;
  msg.t = type;
  msg.d = data;
  try {
    win.postMessage(msg, '*');
  } catch (e) {
    // Frame went away.
  }
}

export function sendUp(type, data) {
  if (!isTop) send(window.parent, type, data);
}

export function on(type, fn) {
  handlers[type] = fn;
}

// The <iframe>/<frame> element in this document whose window is `win`.
export function frameFor(win) {
  if (!win) return null;
  var tags = ['iframe', 'frame'];
  for (var t = 0; t < tags.length; t++) {
    var list = document.getElementsByTagName(tags[t]);
    for (var i = 0; i < list.length; i++) {
      if (list[i].contentWindow === win) return list[i];
    }
  }
  return null;
}

export function start() {
  window.addEventListener(
    'message',
    function (e) {
      var m = e.data;
      if (!m || typeof m !== 'object' || m[MARK] !== 1) return;
      // Keep our traffic away from the page's own message handlers.
      e.stopImmediatePropagation();
      var h = handlers[m.t];
      if (!h) return;
      try {
        h(m.d, e.source);
      } catch (err) {
        // Never let Brewser break the page.
      }
    },
    true
  );
}

export function fromParent(source) {
  return !isTop && source === window.parent;
}
