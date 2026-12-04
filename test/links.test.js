import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkTarget, viewUrl, imageAddress } from '../src/text/links.js';

const DOC = '/home/me/notes/week 3/notes.md';

test('a link to a file beside the document leads to that file on disk', () => {
  // Left to the browser, "plot.py" is asked of the txted server itself, which answers "no such route: GET /plot.py".
  assert.deepEqual(linkTarget('plot.py', DOC), { kind: 'file', path: '/home/me/notes/week 3/plot.py' });
  assert.deepEqual(linkTarget('./code/fit.py', DOC), { kind: 'file', path: '/home/me/notes/week 3/code/fit.py' });
  assert.deepEqual(linkTarget('../figures/', DOC), { kind: 'file', path: '/home/me/notes/figures' });
  assert.deepEqual(linkTarget('/data/runs/a.csv', DOC), { kind: 'file', path: '/data/runs/a.csv' });
});

test('what follows ? or # is not part of the file name, and %20 is a space', () => {
  // The Markdown renderer writes "run me.py" as "run%20me.py".
  assert.deepEqual(linkTarget('../code/run%20me.py?raw=1#L10', DOC), { kind: 'file', path: '/home/me/notes/code/run me.py' });
  assert.deepEqual(linkTarget('100%zz.py', DOC), { kind: 'file', path: '/home/me/notes/week 3/100%zz.py' }, 'not a valid escape: taken as written');
});

test('a link to a file txted edits is a document, to be opened in txted', () => {
  assert.deepEqual(linkTarget('chapter2.md#results', DOC), { kind: 'document', path: '/home/me/notes/week 3/chapter2.md' });
  assert.deepEqual(linkTarget('../paper/main.tex', DOC), { kind: 'document', path: '/home/me/notes/paper/main.tex' });
  assert.equal(linkTarget('refs.bib', DOC).kind, 'document');
  assert.equal(linkTarget('README', DOC).kind, 'file', 'no extension: not known to be text');
});

test('an address with a scheme, or with a host, leads outside and is kept as written', () => {
  for (const url of ['https://example.org/a%20b?c=d#e', 'http://localhost:8000/plot.py', 'mailto:someone@example.org', '//example.org/x.md']) {
    assert.deepEqual(linkTarget(url, DOC), { kind: 'web', url });
  }
});

test('a link to a place in the document itself leads nowhere else, and names the place', () => {
  // The name is what the preview looks up to follow a citation written [1](#ref-1).
  assert.deepEqual(linkTarget('#results', DOC), { kind: 'here', id: 'results' });
  assert.deepEqual(linkTarget('#def:h%C3%A9ritabilit%C3%A9', DOC), { kind: 'here', id: 'def:héritabilité' });
  assert.deepEqual(linkTarget('', DOC), { kind: 'here', id: '' });
  assert.deepEqual(linkTarget('?x=1', DOC), { kind: 'here', id: '' });
});

test('viewUrl is the address at which the server shows a local file, whatever its name holds', () => {
  assert.equal(viewUrl('/a b/c&d#1.png'), '/api/view?path=%2Fa%20b%2Fc%26d%231.png');
});

test('a picture beside the document is loaded through the server; one on the web from where it is', () => {
  // The page has no other way to a local file, and "fig.png" alone would be asked of the txted server's root.
  assert.equal(imageAddress('figures/fit%20one.png', DOC), '/api/view?path=%2Fhome%2Fme%2Fnotes%2Fweek%203%2Ffigures%2Ffit%20one.png');
  assert.equal(imageAddress('https://example.org/a.png', DOC), 'https://example.org/a.png');
  assert.equal(imageAddress('data:image/png;base64,AAAA', DOC), 'data:image/png;base64,AAAA');
  assert.equal(imageAddress('', DOC), '');
});
