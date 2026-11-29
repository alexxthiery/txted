import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, basename, isInside, foldersDownTo, explorerRoot, sortEntries, SORT_ORDERS, ago, resolvePath } from '../src/text/paths.js';

test('dirname and basename split a path at its last slash', () => {
  assert.deepEqual([dirname('/a/b/paper.md'), basename('/a/b/paper.md')], ['/a/b', 'paper.md']);
  assert.deepEqual([dirname('/paper.md'), basename('/paper.md')], ['/', 'paper.md']);
  assert.deepEqual([dirname('/a/b'), basename('/a/b')], ['/a', 'b']);
});

test('isInside: a folder contains itself and what is below it, not its look-alikes', () => {
  assert.equal(isInside('/a/b', '/a/b'), true);
  assert.equal(isInside('/a/b', '/a/b/c/d.md'), true);
  assert.equal(isInside('/a/b', '/a/bc/d.md'), false); // same prefix, different folder
  assert.equal(isInside('/a/b', '/a'), false);
  assert.equal(isInside('/', '/anything/at/all'), true);
});

test('foldersDownTo lists the folders to open to reach a file from the tree root', () => {
  // Opening a file deep in a project must show it in the tree without clicking through.
  assert.deepEqual(foldersDownTo('/proj', '/proj/sections/intro'), ['/proj/sections', '/proj/sections/intro']);
  assert.deepEqual(foldersDownTo('/proj', '/proj'), []);
  assert.deepEqual(foldersDownTo('/', '/a/b'), ['/a', '/a/b']);
  assert.deepEqual(foldersDownTo('/proj', '/elsewhere/x'), []); // not below the root
});

test('explorerRoot keeps the remembered project folder while the file is inside it', () => {
  // Moving between files of one project keeps the tree; a file from elsewhere starts in its own folder.
  assert.equal(explorerRoot('/proj', '/proj/sections'), '/proj');
  assert.equal(explorerRoot('/proj', '/proj'), '/proj');
  assert.equal(explorerRoot('/proj', '/other/place'), '/other/place');
  assert.equal(explorerRoot(null, '/other/place'), '/other/place');
  assert.equal(explorerRoot('', '/other/place'), '/other/place');
});

const HOUR = 3600 * 1000;
const ENTRIES = [
  { name: 'sections', kind: 'dir', mtimeMs: 5 * HOUR },
  { name: 'Figures', kind: 'dir', mtimeMs: 9 * HOUR },
  { name: 'z10.md', kind: 'file', mtimeMs: 1 * HOUR },
  { name: 'z9.md', kind: 'file', mtimeMs: 8 * HOUR },
  { name: 'Notes.md', kind: 'file', mtimeMs: 3 * HOUR },
  { name: 'paper.tex', kind: 'file', mtimeMs: 8 * HOUR },
  { name: 'refs.bib', kind: 'file', mtimeMs: 2 * HOUR },
];
const names = (order) => sortEntries(ENTRIES, order).map((entry) => entry.name);

test('sortEntries by name: folders first, then natural order without regard to case', () => {
  assert.deepEqual(names('name'), ['Figures', 'sections', 'Notes.md', 'paper.tex', 'refs.bib', 'z9.md', 'z10.md']);
});

test('sortEntries by last modified: newest first, folders still first, ties by name', () => {
  // The file just worked on is at the top, which is why one sorts by date.
  assert.deepEqual(names('modified'), ['Figures', 'sections', 'paper.tex', 'z9.md', 'Notes.md', 'refs.bib', 'z10.md']);
});

test('sortEntries by type: grouped by extension, by name inside a group', () => {
  assert.deepEqual(names('type'), ['Figures', 'sections', 'refs.bib', 'Notes.md', 'z9.md', 'z10.md', 'paper.tex']);
});

test('sortEntries leaves the given list alone and refuses an unknown order', () => {
  const before = ENTRIES.map((entry) => entry.name);
  sortEntries(ENTRIES, 'modified');
  assert.deepEqual(ENTRIES.map((entry) => entry.name), before);
  assert.throws(() => sortEntries(ENTRIES, 'size'), /unknown sort order: size/);
  assert.deepEqual(Object.keys(SORT_ORDERS), ['name', 'modified', 'type']);
});

test('ago says roughly how long ago, in the shortest readable form', () => {
  const now = Date.UTC(2026, 10, 28, 12, 0, 0);
  const MIN = 60 * 1000;
  assert.equal(ago(now - 20 * 1000, now), 'now');
  assert.equal(ago(now - 5 * MIN, now), '5 min');
  assert.equal(ago(now - 3 * HOUR, now), '3 h');
  assert.equal(ago(now - 26 * HOUR, now), '1 d');
  assert.equal(ago(now - 13 * 24 * HOUR, now), '13 d');
  assert.equal(ago(now - 40 * 24 * HOUR, now), '6 wk');
  assert.equal(ago(now - 400 * 24 * HOUR, now), '1 yr');
  assert.equal(ago(now + 5 * MIN, now), 'now'); // a clock slightly ahead is not "in the future"
});

test('resolvePath gives the file a relative name points to, as the server would', () => {
  // The page resolves the \input lines of the open file itself; a different
  // answer than the server's would lose that file's place in the outline.
  assert.equal(resolvePath('/paper', 'sections/intro.tex'), '/paper/sections/intro.tex');
  assert.equal(resolvePath('/paper/sub', '../shared/./macros.tex'), '/paper/shared/macros.tex');
  assert.equal(resolvePath('/paper', './a//b.tex'), '/paper/a/b.tex');
  assert.equal(resolvePath('/paper', '/abs/else.tex'), '/abs/else.tex');
  assert.equal(resolvePath('/', '../../x.tex'), '/x.tex');
});
