// The browser menu (top frame only). Opened by holding OK, or by pushing the
// cursor against the top of a page that is already scrolled to the top.
// Driven by focus: arrows move between items, OK picks, Back closes.

import { els, toast } from './ui';
import { HOME_URL, SEARCH_URL } from './config';
import { state as blocker } from './blocker';
import { siteBlockingOn, setSiteBlocking } from './settings';
import * as cursor from './cursor';
import * as video from './video';
import { summary } from './diag';

var open = false;
var editing = false;
var row = 0;
var col = 0;
var rows = []; // [[addressItem], [buttons...]]
var input = null;
var buttons = {};
var hint = null;
var check = null;

export function isHome() {
  return location.href.split('#')[0] === HOME_URL;
}

export function toUrl(text) {
  var s = text.replace(/^\s+|\s+$/g, '');
  if (!s) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return s;
  if (!/\s/.test(s) && /^(localhost|[a-z0-9-]+(\.[a-z0-9-]+)+)(:\d+)?([/?#].*)?$/i.test(s)) return 'https://' + s;
  return SEARCH_URL + encodeURIComponent(s);
}

function playerUrl() {
  var f = video.videoFrame();
  return f && /^https?:/i.test(f.src) ? f.src : '';
}

function go(url) {
  close();
  location.href = url;
}

var ACTIONS = {
  back: function () {
    close();
    history.back();
  },
  forward: function () {
    close();
    history.forward();
  },
  reload: function () {
    close();
    location.reload();
  },
  home: function () {
    go(HOME_URL);
  },
  add: function () {
    var title = document.title || location.hostname;
    go(HOME_URL + '#add=' + encodeURIComponent(location.href) + '&title=' + encodeURIComponent(title));
  },
  ads: function () {
    var turnOn = !siteBlockingOn();
    setSiteBlocking(turnOn);
    close();
    toast(turnOn ? 'Ad blocking on for ' + location.hostname + '. Reloading' : 'Ads allowed on ' + location.hostname + ' until TizenBrew restarts (popups stay blocked). Reloading');
    setTimeout(function () {
      location.reload();
    }, 700);
  },
  fill: function () {
    close();
    toast(video.toggleFill());
  },
  // Opens the page's player frame as the page itself: it then gets the
  // remote directly, which helps when the player can't be reached inside.
  player: function () {
    var f = playerUrl();
    if (f) go(f);
  },
  close: function () {
    close();
  }
};

var BUTTONS = [
  ['back', 'Back'],
  ['forward', 'Forward'],
  ['reload', 'Reload'],
  ['home', 'Home'],
  ['add', 'Add to Home'],
  ['ads', 'Ads'],
  ['fill', 'Fill screen'],
  ['player', 'Open player'],
  ['close', 'Close']
];

function build() {
  var menu = els.menu;
  var r1 = document.createElement('div');
  r1.className = 'row';
  r1.innerHTML = '<div class="brand">Brewser</div>';
  input = document.createElement('input');
  input.className = 'addr';
  input.type = 'text';
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('autocorrect', 'off');
  input.setAttribute('autocapitalize', 'off');
  input.setAttribute('spellcheck', 'false');
  input.setAttribute('placeholder', 'Search DuckDuckGo or type an address');
  input.addEventListener('blur', function () {
    editing = false;
  });
  r1.appendChild(input);
  menu.appendChild(r1);

  var r2 = document.createElement('div');
  r2.className = 'row';
  for (var i = 0; i < BUTTONS.length; i++) {
    var b = document.createElement('div');
    b.className = 'btn';
    b.textContent = BUTTONS[i][1];
    b.__action = BUTTONS[i][0];
    buttons[BUTTONS[i][0]] = b;
    r2.appendChild(b);
  }
  menu.appendChild(r2);

  hint = document.createElement('div');
  hint.className = 'hint';
  menu.appendChild(hint);

  check = document.createElement('div');
  check.className = 'check';
  menu.appendChild(check);
}

function visibleButtons() {
  var list = [];
  for (var i = 0; i < BUTTONS.length; i++) {
    var b = buttons[BUTTONS[i][0]];
    if (b.className.indexOf(' off') === -1) list.push(b);
  }
  return list;
}

function refresh() {
  input.value = isHome() ? '' : location.href;
  buttons.add.className = 'btn' + (isHome() ? ' off' : '');
  buttons.player.className = 'btn' + (playerUrl() ? '' : ' off');
  var adsOn = siteBlockingOn();
  buttons.ads.textContent = adsOn ? 'Ads: blocked' : 'Ads: allowed';
  buttons.ads.className = 'btn' + (adsOn ? '' : ' warn');
  buttons.fill.textContent = video.isFilled() ? 'Exit full screen' : 'Fill screen';
  hint.textContent =
    (adsOn ? 'Blocked on this page: ' + blocker.blocked + '. ' : 'Ad blocking is off for this site. ') +
    'Arrows move, OK selects, Back closes.';
  var fs = video.fullscreenElement();
  check.textContent = summary(cursor.describe() + (fs ? ' \u00b7 page full screen: ' + fs.tagName.toLowerCase() : ''));
  rows = [[input], visibleButtons()];
}

function paint() {
  input.className = 'addr' + (row === 0 ? ' f' : '');
  var list = rows[1];
  for (var i = 0; i < list.length; i++) {
    var base = list[i].className.replace(/\s*\bf\b/g, '');
    list[i].className = base + (row === 1 && col === i ? ' f' : '');
  }
}

export function isOpen() {
  return open;
}

export function isEditing() {
  return editing;
}

export function show() {
  if (open) return;
  if (video.isFilled()) video.exitFill();
  open = true;
  refresh();
  row = 1;
  col = 0;
  paint();
  els.menu.className = 'menu open';
  cursor.setHidden(true);
}

export function close() {
  if (!open) return;
  stopEditing();
  open = false;
  els.menu.className = 'menu';
  cursor.setHidden(false);
}

function startEditing() {
  editing = true;
  input.focus();
  try {
    input.setSelectionRange(0, input.value.length);
  } catch (e) {
    // ignore
  }
}

export function stopEditing() {
  if (!editing) return;
  editing = false;
  input.blur();
}

export function submit() {
  var url = toUrl(input.value);
  stopEditing();
  if (url) go(url);
}

// Arrow keys and OK while the menu is open.
export function key(name) {
  if (name === 'ok') {
    if (row === 0) startEditing();
    else {
      var b = rows[1][col];
      if (b) ACTIONS[b.__action]();
    }
    return;
  }
  if (name === 'up') row = 0;
  else if (name === 'down') row = 1;
  else if (name === 'left' && row === 1) col = Math.max(0, col - 1);
  else if (name === 'right' && row === 1) col = Math.min(rows[1].length - 1, col + 1);
  paint();
}

export function init() {
  build();
}
