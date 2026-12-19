// A short record of what the remote sent and what went wrong, shown at the
// bottom of the menu. On a TV there are no developer tools, so this line is
// how a problem gets reported.

export var VERSION = __VERSION__;

var keys = [];
var lastError = '';
var events = [];

// Repeats of the same key collapse into a count, so holding a button
// doesn't push everything else out (and shows whether the TV repeats).
export function noteKey(type, k) {
  var label = k + (type === 'keydown' ? '\u2193' : '\u2191');
  var last = keys[keys.length - 1];
  if (last && last.label === label) {
    last.n++;
    return;
  }
  keys.push({ label: label, n: 1 });
  if (keys.length > 10) keys.shift();
}

function keyText() {
  var out = [];
  for (var i = 0; i < keys.length; i++) out.push(keys[i].label + (keys[i].n > 1 ? '\u00d7' + keys[i].n : ''));
  return out.length ? out.join(' ') : 'none';
}

export function noteError(where, e) {
  lastError = where + ': ' + (e && e.message ? e.message : String(e));
  if (window.console && console.error) console.error('Brewser', lastError);
  return lastError;
}

// Something worth knowing that is not an error (a refused video, a click
// that could not reach a player).
export function noteEvent(text) {
  for (var i = 0; i < events.length; i++) if (events[i] === text) return;
  events.push(text);
  if (events.length > 6) events.shift();
}

export function summary(extra) {
  return (
    'Brewser ' + VERSION +
    ' \u00b7 last keys: ' + keyText() +
    (extra ? ' \u00b7 ' + extra : '') +
    (events.length ? ' \u00b7 ' + events.join(' \u00b7 ') : '') +
    (lastError ? ' \u00b7 problem: ' + lastError : '')
  );
}
