// Newer built-in functions that old TV engines lack (2017 TVs run a
// Chromium 47 era engine, 2019 TVs Chromium 63). Modern sites and video
// players call them without checking, and stop with an error where they are
// missing. Each one is added only if the engine doesn't have it, and hidden
// from for..in loops like the real thing.

function define(obj, name, value) {
  if (!obj || name in obj) return;
  try {
    Object.defineProperty(obj, name, { value: value, writable: true, configurable: true, enumerable: false });
  } catch (e) {
    // ignore
  }
}

function toLength(n) {
  n = Math.floor(Number(n)) || 0;
  return n < 0 ? 0 : n;
}

function relIndex(len, i) {
  i = Math.trunc ? Math.trunc(Number(i) || 0) : Math.floor(Number(i) || 0);
  return i < 0 ? len + i : i;
}

function flatten(out, arr, depth) {
  for (var i = 0; i < arr.length; i++) {
    if (!(i in arr)) continue;
    var v = arr[i];
    if (depth > 0 && Array.isArray(v)) flatten(out, v, depth - 1);
    else out.push(v);
  }
  return out;
}

function settle(p) {
  return Promise.resolve(p).then(
    function (value) {
      return { status: 'fulfilled', value: value };
    },
    function (reason) {
      return { status: 'rejected', reason: reason };
    }
  );
}

function toArray(iterable) {
  return Array.from ? Array.from(iterable) : Array.prototype.slice.call(iterable);
}

export function install() {
  var W = window;
  var AP = Array.prototype;
  var SP = String.prototype;
  var OP = Object;

  define(W, 'globalThis', W);

  // ---- Object
  define(OP, 'entries', function (o) {
    return OP.keys(o).map(function (k) {
      return [k, o[k]];
    });
  });
  define(OP, 'values', function (o) {
    return OP.keys(o).map(function (k) {
      return o[k];
    });
  });
  define(OP, 'fromEntries', function (entries) {
    var o = {};
    toArray(entries).forEach(function (e) {
      o[e[0]] = e[1];
    });
    return o;
  });
  define(OP, 'hasOwn', function (o, k) {
    return OP.prototype.hasOwnProperty.call(o, k);
  });
  define(OP, 'getOwnPropertyDescriptors', function (o) {
    var out = {};
    var keys = OP.getOwnPropertyNames(o);
    if (OP.getOwnPropertySymbols) keys = keys.concat(OP.getOwnPropertySymbols(o));
    keys.forEach(function (k) {
      out[k] = OP.getOwnPropertyDescriptor(o, k);
    });
    return out;
  });

  // ---- Array
  define(AP, 'includes', function (v, from) {
    var len = toLength(this.length);
    for (var i = Math.max(relIndex(len, from), 0); i < len; i++) {
      var x = this[i];
      if (x === v || (x !== x && v !== v)) return true;
    }
    return false;
  });
  define(AP, 'flat', function (depth) {
    return flatten([], this, depth === undefined ? 1 : Number(depth) || 0);
  });
  define(AP, 'flatMap', function (fn, thisArg) {
    return flatten([], AP.map.call(this, fn, thisArg), 1);
  });
  define(AP, 'at', function (i) {
    var len = toLength(this.length);
    i = relIndex(len, i);
    return i < 0 || i >= len ? undefined : this[i];
  });
  define(AP, 'findLast', function (fn, thisArg) {
    for (var i = toLength(this.length) - 1; i >= 0; i--) if (fn.call(thisArg, this[i], i, this)) return this[i];
    return undefined;
  });
  define(AP, 'findLastIndex', function (fn, thisArg) {
    for (var i = toLength(this.length) - 1; i >= 0; i--) if (fn.call(thisArg, this[i], i, this)) return i;
    return -1;
  });
  define(AP, 'toReversed', function () {
    return AP.slice.call(this).reverse();
  });
  define(AP, 'toSorted', function (cmp) {
    return AP.slice.call(this).sort(cmp);
  });
  define(AP, 'toSpliced', function () {
    var copy = AP.slice.call(this);
    AP.splice.apply(copy, arguments);
    return copy;
  });
  define(AP, 'with', function (i, v) {
    var copy = AP.slice.call(this);
    var len = copy.length;
    i = relIndex(len, i);
    if (i < 0 || i >= len) throw new RangeError('Invalid index');
    copy[i] = v;
    return copy;
  });

  // ---- String
  define(SP, 'padStart', function (len, fill) {
    var s = String(this);
    fill = fill === undefined ? ' ' : String(fill);
    if (s.length >= len || !fill) return s;
    var pad = '';
    while (pad.length < len - s.length) pad += fill;
    return pad.slice(0, len - s.length) + s;
  });
  define(SP, 'padEnd', function (len, fill) {
    var s = String(this);
    fill = fill === undefined ? ' ' : String(fill);
    if (s.length >= len || !fill) return s;
    var pad = '';
    while (pad.length < len - s.length) pad += fill;
    return s + pad.slice(0, len - s.length);
  });
  define(SP, 'trimStart', SP.trimLeft || function () {
    return String(this).replace(/^\s+/, '');
  });
  define(SP, 'trimEnd', SP.trimRight || function () {
    return String(this).replace(/\s+$/, '');
  });
  define(SP, 'at', function (i) {
    var s = String(this);
    i = relIndex(s.length, i);
    return i < 0 || i >= s.length ? undefined : s.charAt(i);
  });
  define(SP, 'replaceAll', function (search, replacement) {
    var s = String(this);
    if (search instanceof RegExp) {
      if (search.flags !== undefined ? search.flags.indexOf('g') === -1 : !search.global) {
        throw new TypeError('replaceAll must be called with a global RegExp');
      }
      return s.replace(search, replacement);
    }
    var parts = s.split(String(search));
    if (typeof replacement === 'function') {
      var out = parts[0];
      var pos = parts[0].length;
      for (var i = 1; i < parts.length; i++) {
        out += replacement(String(search), pos, s) + parts[i];
        pos += String(search).length + parts[i].length;
      }
      return out;
    }
    return parts.join(String(replacement).replace(/\$\$/g, '$'));
  });
  define(SP, 'matchAll', function (re) {
    var flags = re.flags !== undefined ? re.flags : (re.global ? 'g' : '') + (re.ignoreCase ? 'i' : '') + (re.multiline ? 'm' : '');
    if (flags.indexOf('g') === -1) throw new TypeError('matchAll must be called with a global RegExp');
    var r = new RegExp(re.source, flags);
    var s = String(this);
    var found = [];
    var m;
    while ((m = r.exec(s)) !== null) {
      found.push(m);
      if (m[0] === '') r.lastIndex++;
    }
    return found[Symbol.iterator]();
  });

  // ---- Symbol
  if (W.Symbol && Symbol.prototype && !('description' in Symbol.prototype)) {
    try {
      Object.defineProperty(Symbol.prototype, 'description', {
        configurable: true,
        get: function () {
          var m = /^Symbol\(([\s\S]*)\)$/.exec(this.toString());
          return m ? m[1] : undefined;
        }
      });
    } catch (e) {
      // ignore
    }
  }

  // ---- Promise
  if (W.Promise) {
    define(Promise.prototype, 'finally', function (fn) {
      var C = this.constructor || Promise;
      return this.then(
        function (v) {
          return C.resolve(fn()).then(function () {
            return v;
          });
        },
        function (e) {
          return C.resolve(fn()).then(function () {
            throw e;
          });
        }
      );
    });
    define(Promise, 'allSettled', function (list) {
      return Promise.all(toArray(list).map(settle));
    });
    define(Promise, 'any', function (list) {
      var items = toArray(list);
      return new Promise(function (resolve, reject) {
        var left = items.length;
        var errors = [];
        if (!left) reject(new Error('All promises were rejected'));
        items.forEach(function (p, i) {
          Promise.resolve(p).then(resolve, function (e) {
            errors[i] = e;
            if (--left === 0) {
              var err = new Error('All promises were rejected');
              err.errors = errors;
              reject(err);
            }
          });
        });
      });
    });
    define(Promise, 'withResolvers', function () {
      var out = {};
      out.promise = new Promise(function (resolve, reject) {
        out.resolve = resolve;
        out.reject = reject;
      });
      return out;
    });
  }

  define(W, 'queueMicrotask', function (fn) {
    Promise.resolve().then(fn).catch(function (e) {
      setTimeout(function () {
        throw e;
      }, 0);
    });
  });

  // ---- crypto.randomUUID
  if (W.crypto && W.crypto.getRandomValues) {
    define(W.crypto, 'randomUUID', function () {
      var b = new Uint8Array(16);
      W.crypto.getRandomValues(b);
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      var h = [];
      for (var i = 0; i < 16; i++) h.push((b[i] + 0x100).toString(16).slice(1));
      return h.slice(0, 4).join('') + '-' + h.slice(4, 6).join('') + '-' + h.slice(6, 8).join('') + '-' +
        h.slice(8, 10).join('') + '-' + h.slice(10).join('');
    });
  }

  // ---- DOM
  var EP = W.Element && Element.prototype;
  if (EP) {
    define(EP, 'toggleAttribute', function (name, force) {
      var has = this.hasAttribute(name);
      if (force === undefined ? has : !force) {
        this.removeAttribute(name);
        return false;
      }
      if (!has) this.setAttribute(name, '');
      return true;
    });
    define(EP, 'replaceChildren', function () {
      while (this.firstChild) this.removeChild(this.firstChild);
      for (var i = 0; i < arguments.length; i++) {
        var n = arguments[i];
        this.appendChild(typeof n === 'string' ? document.createTextNode(n) : n);
      }
    });
  }

  // AbortController (Chrome 66): enough for code that creates one and
  // listens for "abort"; old engines' fetch simply ignores the signal.
  if (!W.AbortController) {
    var AbortSignalShim = function () {
      this.aborted = false;
      this.reason = undefined;
      this.onabort = null;
      this.__target = document.createDocumentFragment();
    };
    AbortSignalShim.prototype.addEventListener = function (t, fn, o) {
      this.__target.addEventListener(t, fn, o);
    };
    AbortSignalShim.prototype.removeEventListener = function (t, fn, o) {
      this.__target.removeEventListener(t, fn, o);
    };
    AbortSignalShim.prototype.dispatchEvent = function (e) {
      if (typeof this.onabort === 'function' && e.type === 'abort') this.onabort(e);
      return this.__target.dispatchEvent(e);
    };
    AbortSignalShim.prototype.throwIfAborted = function () {
      if (this.aborted) throw this.reason;
    };
    var AbortControllerShim = function () {
      this.signal = new AbortSignalShim();
    };
    AbortControllerShim.prototype.abort = function (reason) {
      var s = this.signal;
      if (s.aborted) return;
      s.aborted = true;
      s.reason = reason === undefined ? new Error('The operation was aborted.') : reason;
      var ev = document.createEvent('Event');
      ev.initEvent('abort', false, false);
      s.dispatchEvent(ev);
    };
    W.AbortController = AbortControllerShim;
    W.AbortSignal = W.AbortSignal || AbortSignalShim;
  }

  // ResizeObserver (Chrome 64): checks sizes a few times a second.
  if (!W.ResizeObserver) {
    var ResizeObserverShim = function (callback) {
      this.__cb = callback;
      this.__items = [];
      this.__timer = 0;
    };
    ResizeObserverShim.prototype.observe = function (el) {
      for (var i = 0; i < this.__items.length; i++) if (this.__items[i].el === el) return;
      this.__items.push({ el: el, w: -1, h: -1 });
      var self = this;
      if (!this.__timer) {
        this.__timer = setInterval(function () {
          self.__check();
        }, 250);
      }
      setTimeout(function () {
        self.__check();
      }, 0);
    };
    ResizeObserverShim.prototype.unobserve = function (el) {
      this.__items = this.__items.filter(function (it) {
        return it.el !== el;
      });
    };
    ResizeObserverShim.prototype.disconnect = function () {
      this.__items = [];
      clearInterval(this.__timer);
      this.__timer = 0;
    };
    ResizeObserverShim.prototype.__check = function () {
      var changed = [];
      for (var i = 0; i < this.__items.length; i++) {
        var it = this.__items[i];
        var w = it.el.clientWidth;
        var h = it.el.clientHeight;
        if (w !== it.w || h !== it.h) {
          it.w = w;
          it.h = h;
          var rect = { x: 0, y: 0, top: 0, left: 0, width: w, height: h, right: w, bottom: h };
          var size = [{ inlineSize: w, blockSize: h }];
          changed.push({ target: it.el, contentRect: rect, contentBoxSize: size, borderBoxSize: size });
        }
      }
      if (changed.length) this.__cb(changed, this);
    };
    W.ResizeObserver = ResizeObserverShim;
  }
}
