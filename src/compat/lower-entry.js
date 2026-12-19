// Brewser's script fixer, loaded only on TVs whose browser engine is too old
// for a page's scripts. It rewrites newer syntax (a?.b, a ?? b, catch {},
// class fields, 1_000) into syntax old engines understand, using Sucrase.
import { transform } from 'sucrase';

window.__brewserLower = function (code) {
  return transform(code, { transforms: [], disableESTransforms: false }).code;
};
