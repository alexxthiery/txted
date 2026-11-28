import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { listDirectory } from '../server/dirs.js';
import { InvalidInput } from '../server/errors.js';
import { tempDir } from './helpers.js';

function project(t) {
  const dir = tempDir(t);
  for (const folder of ['sections', 'Figures', '.git', 'node_modules']) fs.mkdirSync(path.join(dir, folder));
  for (const file of ['paper.tex', 'notes.md', 'z10.md', 'z9.md', 'refs.bib', 'todo.txt', 'draft.qmd', 'figure.png', 'data.csv', '.hidden.md', 'Makefile']) {
    fs.writeFileSync(path.join(dir, file), 'x');
  }
  fs.symlinkSync(path.join(dir, 'gone.md'), path.join(dir, 'broken-link.md'));
  return dir;
}

test('a folder lists its folders first, then the documents txted can edit, in natural order', (t) => {
  // The explorer is for moving between papers and notes: images, data, hidden
  // files and dependency folders would only be noise.
  const dir = project(t);
  const listing = listDirectory(dir);
  assert.deepEqual(listing.entries.map((e) => [e.kind, e.name]), [
    ['dir', 'Figures'], ['dir', 'sections'],
    ['file', 'draft.qmd'], ['file', 'notes.md'], ['file', 'paper.tex'], ['file', 'refs.bib'], ['file', 'todo.txt'], ['file', 'z9.md'], ['file', 'z10.md'],
  ]);
  assert.equal(listing.path, dir);
  assert.equal(listing.parent, path.dirname(dir));
  assert.equal(listing.entries[3].path, path.join(dir, 'notes.md'));
  // Modification times let the explorer sort by "last modified".
  assert.equal(listing.entries[3].mtimeMs, fs.statSync(path.join(dir, 'notes.md')).mtimeMs);
  assert.equal(listing.entries[0].mtimeMs, fs.statSync(path.join(dir, 'Figures')).mtimeMs);
});

test('files with unsaved work are flagged', (t) => {
  const dir = project(t);
  const withDraft = path.join(dir, 'paper.tex');
  const flagged = listDirectory(dir, (file) => file === withDraft).entries.filter((e) => e.draft).map((e) => e.name);
  assert.deepEqual(flagged, ['paper.tex']);
});

test('the top of the file system has no parent', () => {
  assert.equal(listDirectory(path.parse(process.cwd()).root).parent, null);
});

test('what is not a readable folder is refused, saying why', (t) => {
  const dir = project(t);
  for (const [target, message] of [
    [path.join(dir, 'notes.md'), /not a folder/],
    [path.join(dir, 'missing'), /folder does not exist/],
    ['relative/folder', /path must be absolute/],
  ]) {
    assert.throws(() => listDirectory(target), (error) => error instanceof InvalidInput && message.test(error.message), target);
  }
});
