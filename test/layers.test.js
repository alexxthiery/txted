// The layers of the code, enforced: the folder a file is in says what it may
// use. Lower layers know nothing of higher ones, so the rules of the comment
// syntax run in the command line and in the tests without a browser.
// AGENTS.md ("Where code goes") says what each layer is for.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../server/server.js';

// Each layer may import from itself and from the layers listed before it.
const LAYERS = ['src/text', 'src/state', 'src/logic', 'src/ui'];
const EDITOR_PACKAGE = /^(@codemirror\/|@lezer\/|codemirror$|pdfjs-dist)/;

const filesIn = (folder) => fs.readdirSync(path.join(ROOT, folder)).filter((name) => name.endsWith('.js')).map((name) => `${folder}/${name}`);
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
/** What a file imports, as written; a type named in a comment (`import('./x.js')`) counts too. */
const imports = (file) => [...read(file).matchAll(/(?:^import\s[^'"]*?|\bfrom\s+|\bimport\()['"]([^'"]+)['"]/gm)].map((match) => match[1]);
/** The folder a relative import of `file` leads to. */
const folderOf = (file, specifier) => path.posix.dirname(path.posix.join(path.posix.dirname(file), specifier));

test('every file of the page is in the folder of its layer', () => {
  // A file dropped beside main.js has no rule: say which layer it belongs to by where it is put.
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'src')).sort(), ['logic', 'main.js', 'state', 'styles', 'text', 'ui']);
  for (const layer of LAYERS) assert.ok(filesIn(layer).length > 0, `${layer} is empty`);
});

test('a file imports only from its own layer and the layers below it', () => {
  const offenders = [];
  LAYERS.forEach((layer, index) => {
    const allowed = LAYERS.slice(0, index + 1);
    for (const file of filesIn(layer)) {
      for (const specifier of imports(file).filter((name) => name.startsWith('.'))) {
        if (!allowed.includes(folderOf(file, specifier))) offenders.push(`${file} imports ${specifier}`);
      }
    }
  });
  assert.deepEqual(offenders, []);
});

test('the text layer is plain text in, plain data out: no editor, no page', () => {
  // The command line and the server import these files; in Node there is no document and no window.
  const offenders = [];
  for (const file of filesIn('src/text')) {
    for (const specifier of imports(file)) if (EDITOR_PACKAGE.test(specifier)) offenders.push(`${file} imports ${specifier}`);
    const page = read(file).match(/\b(document|window|navigator|localStorage)\.[a-zA-Z]+/);
    if (page) offenders.push(`${file} uses ${page[0]}`);
  }
  assert.deepEqual(offenders, []);
});

test('the server and the command line take nothing from the page but the text layer', () => {
  const offenders = [];
  for (const file of [...filesIn('server'), ...filesIn('bin')]) {
    for (const specifier of imports(file).filter((name) => name.startsWith('.'))) {
      const folder = folderOf(file, specifier);
      if (!['server', 'bin', 'src/text'].includes(folder)) offenders.push(`${file} imports ${specifier}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test('the rule has teeth: an import that climbs a layer is seen', () => {
  // Guards the test itself: a pattern that matched nothing would pass everything.
  assert.ok(imports('src/logic/disk.js').includes('./unsaved.js'));
  assert.ok(imports('src/main.js').some((specifier) => specifier.startsWith('./ui/')));
  assert.equal(folderOf('src/logic/disk.js', '../ui/banners.js'), 'src/ui');
  assert.equal(folderOf('server/routes.js', '../src/text/filetypes.js'), 'src/text');
});
