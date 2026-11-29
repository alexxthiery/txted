import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { viewFile } from '../server/viewfile.js';
import { InvalidInput } from '../server/errors.js';
import { tempDir } from './helpers.js';

function folderWith(t, files) {
  const dir = tempDir(t);
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
  return dir;
}

test('a text file of any kind is shown as plain text', (t) => {
  const dir = folderWith(t, { 'plot.py': 'import numpy as np\n', 'Makefile': 'all:\n\techo hi\n', 'data.csv': 'a,b\n1,2\n' });
  for (const name of ['plot.py', 'Makefile', 'data.csv']) {
    const reply = viewFile(path.join(dir, name));
    assert.equal(reply.file, path.join(dir, name));
    assert.equal(reply.contentType, 'text/plain; charset=utf-8', name);
  }
});

test('a web page on disk is shown as its source, never run', (t) => {
  // Served as HTML it would run in the editor's own page origin, with the cookie that lets the page write files.
  const dir = folderWith(t, { 'evil.html': '<script>fetch("/api/file", {method: "PUT"})</script>', 'page.HTM': '<b>x</b>', 'doc.xhtml': '<html/>' });
  for (const name of ['evil.html', 'page.HTM', 'doc.xhtml']) {
    assert.equal(viewFile(path.join(dir, name)).contentType, 'text/plain; charset=utf-8', name);
  }
});

test('pictures and PDFs are served as what they are; a drawing that could hold scripts is boxed in', (t) => {
  const dir = folderWith(t, { 'a.png': Buffer.from([0x89, 0x50, 0, 1]), 'b.JPG': Buffer.from([0xff, 0xd8, 0]), 'c.pdf': '%PDF-1.5\n\0', 'd.svg': '<svg onload="alert(1)"/>', 'e.gif': 'GIF89a\0', 'f.webp': 'RIFF\0' });
  const type = (name) => viewFile(path.join(dir, name));
  assert.equal(type('a.png').contentType, 'image/png');
  assert.equal(type('b.JPG').contentType, 'image/jpeg');
  assert.equal(type('e.gif').contentType, 'image/gif');
  assert.equal(type('f.webp').contentType, 'image/webp');
  assert.equal(type('c.pdf').contentType, 'application/pdf');
  assert.equal(type('d.svg').contentType, 'image/svg+xml');
  // An SVG opened in a tab is a document that can run scripts: the sandbox takes that away.
  assert.equal(type('d.svg').headers['Content-Security-Policy'], 'sandbox');
  assert.equal(type('a.png').headers['Content-Security-Policy'], 'sandbox');
  assert.equal(type('c.pdf').headers['Content-Security-Policy'], undefined, 'the browser\'s PDF viewer does not start in a sandbox');
});

test('what cannot be shown is refused with the reason and the path', (t) => {
  const dir = folderWith(t, { 'model.bin': Buffer.from([1, 2, 0, 3]), 'latin1.txt': Buffer.from([0x63, 0x61, 0x66, 0xe9]) });
  const refused = (file, pattern) => assert.throws(() => viewFile(file), (error) => error instanceof InvalidInput && pattern.test(error.message) && error.message.includes(file), file);
  refused(path.join(dir, 'missing.py'), /no such file/);
  refused(dir, /folder/);
  refused(path.join(dir, 'model.bin'), /binary/);
  refused(path.join(dir, 'latin1.txt'), /UTF-8/);
  assert.throws(() => viewFile('relative/plot.py'), InvalidInput);
});
