// Shared constants. Keep this file free of side effects.

export var HOME_URL = 'https://node997.github.io/tizentube-browser/';
export var SEARCH_URL = 'https://html.duckduckgo.com/html/?q=';

// Samsung Tizen remote key codes (KeyboardEvent.keyCode). Old TVs have no
// KeyboardEvent.key, so codes are the only reliable way to tell keys apart.
export var KEY = {
  LEFT: 37,
  UP: 38,
  RIGHT: 39,
  DOWN: 40,
  ENTER: 13,
  BACK: 10009,
  ESCAPE: 27, // desktop stand-in for Back
  PLAY_PAUSE: 10252,
  PLAY: 415,
  PAUSE: 19,
  STOP: 413,
  FAST_FORWARD: 417,
  REWIND: 412,
  CHANNEL_UP: 427,
  CHANNEL_DOWN: 428,
  PAGE_UP: 33, // desktop stand-in for CH up
  PAGE_DOWN: 34, // desktop stand-in for CH down
  IME_DONE: 65376,
  IME_CANCEL: 65385
};

export var LONG_PRESS_MS = 600;
export var SEEK_SECONDS = 10;

// Hosts that must never be blocked, whatever the lists say.
export var ALWAYS_ALLOWED = [
  'node997.github.io',
  'duckduckgo.com',
  'cdn.jsdelivr.net'
];
