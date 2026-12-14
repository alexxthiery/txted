import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteItems, placedNotes, lineKey, stackNotes, sameNotes, carriedPlaces } from '../src/text/notelayout.js';

const OPEN = '/p/sections/one.tex';
// The paper as the server lists it. Its idea of the open file is the saved one: stale while there are unsaved edits.
const PAPER = { files: [
  { path: '/p/main.tex', name: 'main.tex', comments: [{ line: 3, text: 'opening', comment: 'too long?', lastLine: 3 }] },
  { path: OPEN, name: 'sections/one.tex', comments: [{ line: 9, text: 'stale', comment: 'as saved', lastLine: 9 }] },
  { path: '/p/sections/two.tex', name: 'sections/two.tex', comments: [{ line: 1, text: 'b', comment: 'c', lastLine: 1 }, { line: 40, text: 'd', comment: 'e', lastLine: 42 }] },
] };
// Comments of the open file, from the editor: 0-based lines of the text being edited.
const OWN = [{ index: 0, line: 4, lastLine: 4, text: 'claim', body: 'cite' }, { index: 1, line: 12, lastLine: 15, text: 'new', body: 'just typed' }];
const threeLinesAdded = (line) => Math.max(0, line - 3); // three unsaved lines at the top of the open file

test('noteItems lists the comments of the whole paper, the open file as it is in the editor', () => {
  // The server's copy of the open file must not appear next to the live one:
  // a comment edited a second ago would show twice, once outdated.
  const items = noteItems(OWN, PAPER, OPEN, threeLinesAdded);
  assert.deepEqual(items.map((item) => [item.file, item.line, item.text, item.comment, item.index]), [
    ['/p/main.tex', 3, 'opening', 'too long?', null],
    [OPEN, 2, 'claim', 'cite', 0],
    [OPEN, 10, 'new', 'just typed', 1],
    ['/p/sections/two.tex', 1, 'b', 'c', null],
    ['/p/sections/two.tex', 40, 'd', 'e', null],
  ]);
  assert.deepEqual(items.map((item) => item.name), ['main.tex', null, null, 'sections/two.tex', 'sections/two.tex']);
});

test('noteItems asks for the line of the saved text, counted from 1 as the PDF lookup wants', () => {
  // The PDF was built from the saved file: a comment three lines further down
  // in the editor is still on its old line there.
  assert.deepEqual(noteItems(OWN, null, OPEN, (line) => line).map((item) => item.line), [5, 13]);
  assert.deepEqual(noteItems(OWN, null, OPEN, threeLinesAdded).map((item) => item.line), [2, 10]);
});

test('noteItems says on which line each comment ends: its note marks all of the commented text', () => {
  // A comment on a paragraph written on four lines had its band on one typeset line.
  assert.deepEqual(noteItems(OWN, PAPER, OPEN, threeLinesAdded).map((item) => [item.line, item.to]), [[3, 3], [2, 2], [10, 13], [1, 1], [40, 42]]);
});

test('noteItems shows the open file even when the paper does not list it, or is not known yet', () => {
  const elsewhere = { files: [PAPER.files[0]] };
  assert.deepEqual(noteItems(OWN, elsewhere, OPEN, (line) => line).map((item) => item.text), ['claim', 'new', 'opening']);
  assert.deepEqual(noteItems(OWN, null, OPEN, (line) => line).map((item) => item.text), ['claim', 'new']);
  assert.deepEqual(noteItems([], null, OPEN, (line) => line), []);
});

const PLACE = (page, y) => ({ page, x: 72, y, width: 300, height: 9 });
const ITEMS = [
  { file: '/p/main.tex', line: 3, to: 3, text: 'opening', comment: 'too long?', index: null, name: 'main.tex' },
  { file: OPEN, line: 2, to: 2, text: 'claim', comment: 'cite', index: 0, name: null },
  { file: OPEN, line: 10, to: 13, text: 'new', comment: 'just typed', index: 1, name: null },
];

test('placedNotes gives each note its place in the PDF on screen, and leaves out a line that is not in it', () => {
  // A comment inside \iffalse, or in a file the main document no longer pulls in, has no place: no note.
  const now = new Map([[lineKey(ITEMS[0]), PLACE(1, 100)], [lineKey(ITEMS[1]), null], [lineKey(ITEMS[2]), PLACE(4, 250)]]);
  assert.deepEqual(placedNotes(ITEMS, now, new Map()).map((note) => [note.text, note.place.page, note.place.y, note.index]),
    [['opening', 1, 100, null], ['new', 4, 250, 1]]);
  assert.deepEqual(placedNotes(ITEMS, new Map(), new Map()), [], 'nothing located yet');
});

test('placedNotes keeps a note where it was in the previous PDF until the new one has been searched', () => {
  // After each build every line is located again, which takes a moment for a long paper.
  // Without this the notes vanish and the pages change width at every save.
  const before = new Map([[lineKey(ITEMS[0]), PLACE(1, 100)], [lineKey(ITEMS[1]), PLACE(3, 40)], [lineKey(ITEMS[2]), PLACE(4, 250)]]);
  assert.deepEqual(placedNotes(ITEMS, new Map(), before).map((note) => note.place.y), [100, 40, 250]);
  // What is known about the PDF on screen wins, also when it says the line is gone.
  const now = new Map([[lineKey(ITEMS[0]), PLACE(2, 130)], [lineKey(ITEMS[1]), null]]);
  assert.deepEqual(placedNotes(ITEMS, now, before).map((note) => [note.text, note.place.page, note.place.y]), [['opening', 2, 130], ['new', 4, 250]]);
});

test('carriedPlaces keeps the notes of the open file through a save that moved its lines', () => {
  // The first comment of a file adds a line above it: after the save every comment below is one line down,
  // and its note, looked for under the new number, vanished until the new PDF had been searched.
  const before = new Map([[lineKey(ITEMS[0]), PLACE(1, 100)], [lineKey(ITEMS[1]), PLACE(3, 40)], [lineKey(ITEMS[2]), PLACE(4, 250)]]);
  const oneLineAdded = (line) => (line >= 1 ? line + 1 : line); // after line 1 (0-based: line 0) of the open file
  const carried = carriedPlaces(before, OPEN, oneLineAdded);
  const moved = [ITEMS[0], { ...ITEMS[1], line: 3, to: 3 }, { ...ITEMS[2], line: 11, to: 14 }];
  assert.deepEqual(placedNotes(moved, new Map(), carried).map((note) => [note.text, note.place.y]), [['opening', 100], ['claim', 40], ['new', 250]]);
  assert.deepEqual(placedNotes(ITEMS, new Map(), carried).map((note) => note.text), ['opening'], 'another file keeps its numbers; the old numbers of this one are gone');
  // A path may hold a colon: the line numbers are the last two parts of the key.
  const odd = { file: '/p/a:b.tex', line: 2, to: 3 };
  assert.deepEqual([...carriedPlaces(new Map([[lineKey(odd), null]]), '/p/a:b.tex', oneLineAdded).keys()], [lineKey({ ...odd, line: 3, to: 4 })]);
});

test('lineKey tells apart the same line number in two files', () => {
  assert.notEqual(lineKey({ file: '/p/a.tex', line: 12 }), lineKey({ file: '/p/b.tex', line: 12 }));
  assert.equal(lineKey({ file: '/p/a.tex', line: 12, to: 12, text: 'x' }), lineKey({ file: '/p/a.tex', line: 12, to: 12, text: 'y' }));
  // A comment that grew by a line covers more of the page: it is located again.
  assert.notEqual(lineKey({ file: '/p/a.tex', line: 12, to: 12 }), lineKey({ file: '/p/a.tex', line: 12, to: 13 }));
});

test('stackNotes leaves notes where they belong when they do not touch', () => {
  assert.deepEqual(stackNotes([{ top: 10, height: 30 }, { top: 100, height: 30 }, { top: 300, height: 50 }], 6), [10, 100, 300]);
});

test('stackNotes pushes a note down just far enough to clear the one above, and so on down a run', () => {
  // Comments on neighbouring lines: each note must stay readable, in the order of the lines.
  const tops = stackNotes([{ top: 100, height: 40 }, { top: 110, height: 20 }, { top: 115, height: 30 }, { top: 400, height: 30 }], 6);
  assert.deepEqual(tops, [100, 146, 172, 400]);
});

test('stackNotes answers in the order the notes were given, whatever that order is', () => {
  // Notes arrive in reading order of the source, which is not always top to bottom on a page (a float, a footnote).
  assert.deepEqual(stackNotes([{ top: 115, height: 30 }, { top: 100, height: 40 }, { top: 110, height: 20 }], 6), [172, 100, 146]);
  assert.deepEqual(stackNotes([], 6), []);
});

test('sameNotes tells an unchanged set of notes from a changed one, so that typing redraws nothing', () => {
  const place = { page: 2, x: 1, y: 2, width: 3, height: 4 };
  const notes = [{ file: OPEN, line: 2, text: 'claim', comment: 'cite', index: 0, place }];
  assert.equal(sameNotes(notes, notes.map((note) => ({ ...note, place: { ...place } }))), true);
  assert.equal(sameNotes(notes, [{ ...notes[0], comment: 'cite!' }]), false);
  assert.equal(sameNotes(notes, [{ ...notes[0], index: 1 }]), false, 'the index is what a click edits');
  assert.equal(sameNotes(notes, [{ ...notes[0], place: { ...place, y: 9 } }]), false);
  assert.equal(sameNotes(notes, [{ ...notes[0], place: { ...place, lines: [place, { ...place, y: 14 }] } }]), false, 'a band more');
  assert.equal(sameNotes(notes, []), false);
  assert.equal(sameNotes(null, []), false, 'nothing drawn yet is not the same as nothing to draw');
});
