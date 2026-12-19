// Lets players inside frames start with sound.
//
// Video sites put their player in a frame from another site. Browsers only
// let a page start video with sound after you interacted with it, and your
// remote's presses land on the page, not in the frame. A page can share that
// with a frame through the frame's "autoplay" permission, so Brewser grants
// it (and "fullscreen") to every frame before it loads. A frame that already
// started loading without it is loaded again, once.

var WANT = ['autoplay', 'fullscreen'];

function connected(el) {
  var de = document.documentElement;
  return !!de && de.contains(el);
}

function prepareFrame(el) {
  if (el.__brewserAllowed) return;
  el.__brewserAllowed = true;
  var allow = el.getAttribute('allow') || '';
  var missing = [];
  for (var i = 0; i < WANT.length; i++) {
    if (!new RegExp('(^|;)\\s*' + WANT[i] + '(\\s|;|$)').test(allow)) missing.push(WANT[i]);
  }
  if (!missing.length) return;
  var base = allow.replace(/[\s;]+$/, '');
  el.setAttribute('allow', (base ? base + '; ' : '') + missing.join('; '));
  if (!el.hasAttribute('allowfullscreen')) el.setAttribute('allowfullscreen', '');
  if (!connected(el)) return;
  // Permissions apply from the next load: load it again. Not in the same
  // moment, or the browser can start that load before it has the new
  // permission.
  setTimeout(function () {
    if (connected(el) && el.getAttribute('src') && /^https?:/i.test(el.src)) el.src = el.src;
  }, 30);
}

// Prepares a frame, or every frame inside an element or fragment.
export function prepare(node) {
  if (!node) return;
  if (node.nodeName === 'IFRAME') {
    prepareFrame(node);
  } else if ((node.nodeType === 1 || node.nodeType === 11) && node.querySelectorAll && node.firstElementChild) {
    var list = node.querySelectorAll('iframe');
    for (var i = 0; i < list.length; i++) prepareFrame(list[i]);
  }
}

export function prepareAll() {
  var list = document.getElementsByTagName('iframe');
  for (var i = 0; i < list.length; i++) prepareFrame(list[i]);
}
