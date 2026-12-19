# Third-party notices

## EasyList

Brewser's ad-server block list is built from
[EasyList](https://easylist.to) (`easylist_adservers.txt` and
`easylist_adservers_popup.txt`), by The EasyList authors.

EasyList is dual licensed under the
[GNU General Public License, version 3 or later](https://www.gnu.org/licenses/gpl-3.0.html)
and the
[Creative Commons Attribution-ShareAlike 3.0 Unported license](https://creativecommons.org/licenses/by-sa/3.0/)
or later.

`src/blocklist-data.js` and `dist/blocklist.txt` are derived from EasyList (they hold hashes of its whole-domain rules). That
data is shared under the Creative Commons Attribution-ShareAlike 3.0 license,
not under Brewser's MIT license. The rest of Brewser is MIT licensed.

## Sucrase and its dependencies

`dist/lower.js` includes:

- [Sucrase](https://github.com/alangpierce/sucrase): MIT License,
  Copyright (c) 2012-2018 various contributors (see Sucrase's AUTHORS).
- [lines-and-columns](https://github.com/eventualbuddha/lines-and-columns):
  MIT License, Copyright (c) 2015 Brian Donovan.
- [ts-interface-checker](https://github.com/gristlabs/ts-interface-checker):
  Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0),
  by Grist Labs.

The MIT License text, for Sucrase and lines-and-columns:

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.

## Babel (loaded at runtime, not included)

On the few pages that need it, Brewser loads `@babel/standalone` from
jsDelivr. Babel is MIT licensed, Copyright (c) 2014-present Sebastian McKenzie
and other contributors.
