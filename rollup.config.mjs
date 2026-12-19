import { babel } from '@rollup/plugin-babel';
import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import replace from '@rollup/plugin-replace';
import terser from '@rollup/plugin-terser';
import fs from 'node:fs';

const test = !!process.env.BREWSER_TEST;
const version = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

// The ad-server table, written next to the main file as plain text. Brewser
// loads it at runtime so the file TizenBrew sends for every page stays small.
function blocklistFile() {
  return {
    name: 'brewser-blocklist',
    writeBundle(options) {
      const src = fs.readFileSync(new URL('./src/blocklist-data.js', import.meta.url), 'utf8');
      const m = /export var DATA = "([A-Za-z0-9+/=]+)";/.exec(src);
      if (!m) throw new Error('No DATA in src/blocklist-data.js');
      fs.writeFileSync(new URL('./' + options.file.replace(/[^/]+$/, 'blocklist.txt'), import.meta.url), m[1]);
    }
  };
}

const main = {
  input: 'src/main.js',
  // A bundle with a missing import would crash on the TV: fail the build.
  onwarn(warning, warn) {
    if (warning.code === 'UNRESOLVED_IMPORT' || warning.code === 'MISSING_GLOBAL_NAME') {
      throw new Error(warning.message);
    }
    warn(warning);
  },
  output: {
    file: test ? 'dist-test/userScript.js' : 'dist/userScript.js',
    format: 'iife',
    strict: true,
    banner: '/*! Brewser for TizenBrew | MIT | https://github.com/node997/brewser */'
  },
  plugins: [
    replace({
      preventAssignment: true,
      values: { __TEST__: JSON.stringify(test), __VERSION__: JSON.stringify(version) }
    }),
    babel({
      babelHelpers: 'bundled',
      // Tizen 3.0 (2017 TVs) runs a Chromium 47 era engine: ship plain ES5.
      presets: [['@babel/preset-env', { targets: { chrome: '47' }, forceAllTransforms: true, modules: false }]]
    }),
    terser({
      ecma: 5,
      compress: { passes: 2 },
      format: { comments: /^!/ }
    }),
    blocklistFile()
  ]
};

// The script fixer for old TVs (Sucrase), loaded by Brewser only when a page
// has scripts the TV's engine can't read. Kept out of the main file so every
// other page stays as light as before.
const lower = {
  input: 'src/compat/lower-entry.js',
  onwarn: main.onwarn,
  output: {
    file: test ? 'dist-test/lower.js' : 'dist/lower.js',
    format: 'iife',
    strict: true,
    banner: '/*! Brewser script fixer | MIT | includes Sucrase and its dependencies, see THIRD_PARTY_NOTICES.md */'
  },
  plugins: [
    resolve({ browser: true, preferBuiltins: false }),
    commonjs(),
    babel({
      babelHelpers: 'bundled',
      exclude: [],
      presets: [['@babel/preset-env', { targets: { chrome: '47' }, forceAllTransforms: true, modules: false }]]
    }),
    terser({ ecma: 5, compress: { passes: 2 }, format: { comments: /^!/ } })
  ]
};

export default [main, lower];
