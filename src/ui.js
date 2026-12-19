// Brewser's on-screen layer (top frame only): cursor, messages and menu.
// Lives in a shadow root so the page's styles can't touch it, and ignores
// the mouse entirely (pointer-events: none) so it never blocks the page.

var CSS =
  ':host{all:initial}' +
  '*{box-sizing:border-box}' +
  '.layer{position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;' +
  'font-family:"Samsung One","SamsungOne",Tizen,Roboto,Arial,sans-serif;color:#fff;line-height:1.25}' +
  // The cursor is drawn with the plainest CSS there is (no 3D, no filters,
  // no compositing hints): some TV graphics chips drop such layers.
  '.cursor{position:absolute;left:0;top:0;width:4vh;height:4vh;transition:opacity .3s}' +
  '.cursor.idle{opacity:0}' +
  '.cursor.hidden{display:none}' +
  '.cursor svg{display:block;width:100%;height:100%;overflow:visible}' +
  '.cursor .ring{position:absolute;left:-.83vh;top:-1.08vh;width:3vh;height:3vh;border-radius:50%;' +
  'border:.4vh solid #4da3ff;opacity:0;transform:scale(.4)}' +
  '.cursor.press .ring{animation:ring .35s ease-out}' +
  '@keyframes ring{0%{opacity:1;transform:scale(.4)}100%{opacity:0;transform:scale(1.4)}}' +
  '.toast{position:absolute;left:50%;bottom:7vh;transform:translateX(-50%);max-width:70vw;' +
  'padding:1.4vh 2.6vh;border-radius:4vh;background:rgba(20,22,28,.92);font-size:2.4vh;' +
  'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:0;transition:opacity .25s}' +
  '.toast.show{opacity:1}' +
  '.menu{position:absolute;left:0;top:0;width:100%;padding:2.2vh 3vw 2.6vh;' +
  'background:rgba(16,18,24,.96);box-shadow:0 .6vh 3vh rgba(0,0,0,.6);display:none}' +
  '.menu.open{display:block}' +
  '.row{display:-webkit-box;display:-webkit-flex;display:flex;-webkit-box-align:center;-webkit-align-items:center;align-items:center}' +
  '.row+.row{margin-top:1.8vh}' +
  '.brand{font-size:2.6vh;font-weight:bold;margin-right:2vw;color:#8fc1ff}' +
  '.addr{-webkit-box-flex:1;-webkit-flex:1;flex:1;height:6vh;padding:0 1.6vw;border-radius:1vh;' +
  'border:.3vh solid transparent;background:#2a2e38;color:#fff;font-size:2.6vh;outline:none;' +
  'font-family:inherit;pointer-events:none}' +
  '.btn{margin-right:1vw;padding:1.3vh 1.5vw;border-radius:1vh;background:#2a2e38;font-size:2.3vh;' +
  'border:.3vh solid transparent;white-space:nowrap}' +
  '.btn.off{display:none}' +
  '.btn.warn{color:#ffb4a8}' +
  '.f{background:#f2f4f8!important;color:#10131a!important;border-color:#4da3ff!important}' +
  '.addr.f{background:#fff!important}' +
  '.hint{margin-top:1.4vh;font-size:1.9vh;color:#a9b0bf}' +
  '.check{margin-top:.8vh;font-size:1.6vh;color:#6f7787;word-wrap:break-word}';

// White arrow, dark outline, and its own soft shadow drawn as a second path.
var ARROW = 'M4 2.5v17.2l4.6-4.4 3.3 7.2 3.2-1.5-3.3-7h6.4z';
var CURSOR_SVG =
  '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">' +
  '<path d="' + ARROW + '" transform="translate(1 1.3)" fill="#000" fill-opacity=".45" stroke="#000" ' +
  'stroke-opacity=".45" stroke-width="2.4" stroke-linejoin="round"/>' +
  '<path d="' + ARROW + '" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';

export var els = {};
var host = null;
var toastTimer = 0;

function make(root, tag, cls, html) {
  var el = document.createElement(tag);
  if (cls) el.className = cls;
  if (html) el.innerHTML = html;
  root.appendChild(el);
  return el;
}

// Only the full-screen element (and what is inside it) is drawn while the
// page is full screen, so Brewser moves inside it when it can hold children.
var NO_CHILDREN = /^(VIDEO|IFRAME|EMBED|OBJECT|IMG|CANVAS|INPUT|TEXTAREA|SELECT)$/;

function attach() {
  var parent = document.documentElement;
  var fs = document.fullscreenElement || document.webkitFullscreenElement || document.webkitCurrentFullScreenElement;
  if (fs && fs !== parent && !NO_CHILDREN.test(fs.tagName)) parent = fs;
  if (parent && host.parentNode !== parent) parent.appendChild(host);
}

export function mount() {
  host = document.createElement('brewser-ui');
  host.setAttribute(
    'style',
    'all:initial;position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;display:block'
  );
  var root = host;
  try {
    if (host.attachShadow) root = host.attachShadow({ mode: 'closed' });
    else if (host.createShadowRoot) root = host.createShadowRoot();
  } catch (e) {
    root = host;
  }
  var style = document.createElement('style');
  style.textContent = CSS;
  root.appendChild(style);

  var layer = make(root, 'div', 'layer');
  els.menu = make(layer, 'div', 'menu');
  els.toast = make(layer, 'div', 'toast');
  els.cursor = make(layer, 'div', 'cursor', CURSOR_SVG + '<div class="ring"></div>');

  attach();
  // Some pages rewrite the whole document; put Brewser back if so.
  setInterval(attach, 2000);
  document.addEventListener('fullscreenchange', attach);
  document.addEventListener('webkitfullscreenchange', attach);
}

export function toast(text, ms) {
  if (!els.toast) return;
  els.toast.textContent = text;
  els.toast.className = 'toast show';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () {
    els.toast.className = 'toast';
  }, ms || 2200);
}
