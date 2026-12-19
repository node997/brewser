// Newer syntax an old TV engine can't read: ?. and ??
window.Lib = function () {};
var cfg = { a: { b: 1 } };
window.libValue = cfg?.a?.b ?? 0;
log.push('lib:' + window.libValue);
