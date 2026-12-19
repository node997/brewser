import { babel } from '@rollup/plugin-babel';
import replace from '@rollup/plugin-replace';
import terser from '@rollup/plugin-terser';

const test = !!process.env.BREWSER_TEST;

export default {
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
    banner: '/*! Brewser for TizenBrew | MIT | https://github.com/node997/tizentube-browser */'
  },
  plugins: [
    replace({
      preventAssignment: true,
      values: { __TEST__: JSON.stringify(test) }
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
    })
  ]
};
