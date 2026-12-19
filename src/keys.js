// Remote control keys.
//
// Top frame: arrows move the cursor, OK clicks, holding OK opens the menu,
// Back goes back, CH up/down scroll a screen, media keys control the video.
// Frames: when a frame has keyboard focus the keys arrive there, so they are
// passed up to the top frame (unless you are typing in a text field there).

import { KEY, LONG_PRESS_MS, SEEK_SECONDS } from './config';
import { isTop, sendUp, on, frameFor } from './messaging';
import { isEditable } from './pointer';
import { toast } from './ui';
import * as cursor from './cursor';
import * as menu from './menu';
import * as video from './video';
import { noteKey, noteError } from './diag';

var ARROWS = {};
ARROWS[KEY.LEFT] = 'L';
ARROWS[KEY.RIGHT] = 'R';
ARROWS[KEY.UP] = 'U';
ARROWS[KEY.DOWN] = 'D';

var MENU_KEYS = { L: 'left', R: 'right', U: 'up', D: 'down' };

var MEDIA = {};
MEDIA[KEY.PLAY_PAUSE] = ['toggle'];
MEDIA[KEY.PLAY] = ['play'];
MEDIA[KEY.PAUSE] = ['pause'];
MEDIA[KEY.STOP] = ['stop'];
MEDIA[KEY.FAST_FORWARD] = ['seek', SEEK_SECONDS];
MEDIA[KEY.REWIND] = ['seek', -SEEK_SECONDS];

var ok = { down: false, timer: 0, last: 0 };

function isBack(k) {
  return k === KEY.BACK || k === KEY.ESCAPE;
}

function consume(e) {
  if (e.preventDefault) e.preventDefault();
  if (e.stopImmediatePropagation) e.stopImmediatePropagation();
}

function activeElement() {
  var el = document.activeElement;
  return el && el !== document.body ? el : null;
}

function mediaFeedback(text) {
  if (text) toast(text, 1200);
}

// Typing finished on the TV keyboard ("Done"): submit simple one-field
// forms (search boxes), otherwise just leave the field.
function finishTyping(el) {
  var form = el.form;
  el.blur();
  if (!form) return;
  var fields = 0;
  for (var i = 0; i < form.elements.length; i++) {
    if (isEditable(form.elements[i])) fields++;
  }
  if (fields !== 1) return;
  var submit = form.querySelector('[type=submit],button:not([type])');
  if (submit) submit.click();
  else form.submit();
}

// ------------------------------------------------------------- OK button

function okDown() {
  var t = Date.now();
  // Auto-repeat while held. If key-up never came, start over after a pause.
  if (ok.down && t - ok.last < 1500) {
    ok.last = t;
    return;
  }
  ok.down = true;
  ok.last = t;
  clearTimeout(ok.timer);
  ok.timer = setTimeout(function () {
    ok.timer = 0;
    if (video.isFilled()) video.exitFill();
    menu.show();
  }, LONG_PRESS_MS);
}

function okUp() {
  if (!ok.down) return;
  ok.down = false;
  if (ok.timer) {
    clearTimeout(ok.timer);
    ok.timer = 0;
    if (menu.isOpen()) menu.key('ok');
    else if (video.isFilled()) mediaFeedback(video.command('toggle'));
    else cursor.click();
  }
}

// ------------------------------------------------------------- handlers

function handleDown(k, e) {
  // Typing in Brewser's address bar.
  if (menu.isEditing()) {
    if (k === KEY.ENTER || k === KEY.IME_DONE) {
      consume(e);
      menu.submit();
    } else if (isBack(k) || k === KEY.IME_CANCEL) {
      consume(e);
      menu.stopEditing();
    } else if (e.stopImmediatePropagation) {
      e.stopImmediatePropagation(); // let the letter through, hide it from the page
    }
    return;
  }

  if (menu.isOpen()) {
    consume(e);
    if (k === KEY.ENTER) okDown();
    else if (ARROWS[k]) menu.key(MENU_KEYS[ARROWS[k]]);
    else if (isBack(k)) menu.close();
    else if (MEDIA[k]) mediaFeedback(video.command(MEDIA[k][0], MEDIA[k][1]));
    return;
  }

  if (video.isFilled()) {
    consume(e);
    if (k === KEY.ENTER) okDown();
    else if (isBack(k)) video.exitFill();
    else if (k === KEY.LEFT) mediaFeedback(video.command('seek', -SEEK_SECONDS));
    else if (k === KEY.RIGHT) mediaFeedback(video.command('seek', SEEK_SECONDS));
    else if (MEDIA[k]) mediaFeedback(video.command(MEDIA[k][0], MEDIA[k][1]));
    return;
  }

  var active = activeElement();
  if (active && isEditable(active)) {
    if (isBack(k) || k === KEY.IME_CANCEL) {
      consume(e);
      active.blur();
      return;
    }
    if (k === KEY.IME_DONE) {
      consume(e);
      finishTyping(active);
      return;
    }
    if (!ARROWS[k]) return; // OK and typing go to the field
    active.blur();
  }

  if (k === KEY.ENTER) {
    consume(e);
    okDown();
  } else if (ARROWS[k]) {
    consume(e);
    cursor.press(ARROWS[k]);
  } else if (isBack(k)) {
    consume(e);
    history.back();
  } else if (k === KEY.CHANNEL_UP || k === KEY.PAGE_UP) {
    consume(e);
    cursor.scrollPage(-1);
  } else if (k === KEY.CHANNEL_DOWN || k === KEY.PAGE_DOWN) {
    consume(e);
    cursor.scrollPage(1);
  } else if (MEDIA[k]) {
    consume(e);
    mediaFeedback(video.command(MEDIA[k][0], MEDIA[k][1]));
  }
}

function handleUp(k, e) {
  if (menu.isEditing()) return;
  if (k === KEY.ENTER) {
    if (!ok.down) return; // OK went to a text field
    consume(e);
    okUp();
    return;
  }
  if (ARROWS[k]) {
    consume(e);
    cursor.release(ARROWS[k]);
  }
}

var lastProblemToast = 0;

// Runs a key handler; a failure is recorded and shown instead of silently
// leaving the remote dead.
function safely(fn, k, e) {
  try {
    fn(k, e);
  } catch (err) {
    var text = noteError('key ' + k, err);
    var t = Date.now();
    if (t - lastProblemToast > 5000) {
      lastProblemToast = t;
      toast('Brewser problem: ' + text, 4000);
    }
  }
}

function forwardable(k) {
  return (
    k === KEY.ENTER || !!ARROWS[k] || isBack(k) || !!MEDIA[k] ||
    k === KEY.CHANNEL_UP || k === KEY.CHANNEL_DOWN || k === KEY.PAGE_UP || k === KEY.PAGE_DOWN
  );
}

export function init() {
  if (isTop) {
    window.addEventListener('keydown', function (e) {
      noteKey('keydown', e.keyCode);
      safely(handleDown, e.keyCode, e);
    }, true);
    window.addEventListener('keyup', function (e) {
      noteKey('keyup', e.keyCode);
      safely(handleUp, e.keyCode, e);
    }, true);
    // Keys passed up from a frame that has focus.
    on('key', function (d, source) {
      var f = frameFor(source);
      if (!f || document.activeElement !== f || !d) return;
      var fake = {};
      noteKey(d.type, d.k);
      safely(d.type === 'keydown' ? handleDown : handleUp, d.k, fake);
    });
    return;
  }

  var pass = function (e) {
    var k = e.keyCode;
    var active = activeElement();
    if (active && isEditable(active)) {
      if (e.type !== 'keydown') return;
      if (isBack(k) || k === KEY.IME_CANCEL) {
        consume(e);
        active.blur();
        return;
      }
      if (k === KEY.IME_DONE) {
        consume(e);
        finishTyping(active);
        return;
      }
      if (!ARROWS[k]) return; // OK and typing go to the field
      active.blur();
    }
    if (!forwardable(k)) return;
    consume(e);
    sendUp('key', { type: e.type, k: k });
  };
  window.addEventListener('keydown', pass, true);
  window.addEventListener('keyup', pass, true);
  // Relay keys from deeper frames.
  on('key', function (d, source) {
    var f = frameFor(source);
    if (f && document.activeElement === f) sendUp('key', d);
  });
}
