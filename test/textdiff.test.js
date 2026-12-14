import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedRange, lineMap } from '../src/text/textdiff.js';

const apply = (text, change) => text.slice(0, change.from) + change.insert + text.slice(change.to);

test('equal texts need no change', () => {
  assert.equal(changedRange('same text', 'same text'), null);
  assert.equal(changedRange('', ''), null);
});

test('only the part that differs is replaced', () => {
  // Replacing more than necessary would move the cursor and bloat undo history.
  assert.deepEqual(changedRange('The quick brown fox', 'The slow brown fox'), { from: 4, to: 9, insert: 'slow' });
  assert.deepEqual(changedRange('one two', 'one and two'), { from: 4, to: 4, insert: 'and ' });
  assert.deepEqual(changedRange('one and two', 'one two'), { from: 4, to: 8, insert: '' });
  assert.deepEqual(changedRange('', 'new'), { from: 0, to: 0, insert: 'new' });
  assert.deepEqual(changedRange('gone', ''), { from: 0, to: 4, insert: '' });
});

test('applying the change always yields the new text', () => {
  // Repeated characters make prefix and suffix overlap: the classic off-by-one trap.
  const pairs = [
    ['aa', 'a'], ['a', 'aa'], ['abab', 'ab'], ['ab', 'abab'], ['aaaa', 'aabaa'], ['xyzxyz', 'xyz'],
    ['line 1\nline 2\n', 'line 1\nline 1.5\nline 2\n'], ['café → x', 'cafe → y'],
    ['{{ a [[b]] }}', 'a'], ['prefix same', 'prefix same suffix'],
  ];
  for (const [oldText, newText] of pairs) {
    const change = changedRange(oldText, newText);
    assert.equal(apply(oldText, change), newText, JSON.stringify([oldText, newText, change]));
    assert.ok(change.from <= change.to && change.to <= oldText.length, JSON.stringify(change));
  }
});

const SAVED = ['zero', 'one', 'two', 'three', 'four', 'five'].join('\n');

test('lineMap: lines below an insertion move down by the lines added, lines above stay', () => {
  // The PDF is built from the saved file; the editor may have moved on. A
  // cursor on "four" must still find "four" in the PDF, not the line above it.
  const current = ['zero', 'one', 'NEW a', 'NEW b', 'NEW c', 'two', 'three', 'four', 'five'].join('\n');
  const map = lineMap(SAVED, current);
  assert.deepEqual([0, 1].map(map.toNew), [0, 1]);
  assert.deepEqual([2, 4, 5].map(map.toNew), [5, 7, 8]);
  assert.deepEqual([5, 7, 8].map(map.toOld), [2, 4, 5]);
  assert.deepEqual([0, 1].map(map.toOld), [0, 1]);
});

test('lineMap: lines below a deletion move up; lines inside a rewritten part land inside it', () => {
  const current = ['zero', 'ONE AND TWO', 'four', 'five'].join('\n'); // lines 1 to 3 became one line
  const map = lineMap(SAVED, current);
  assert.deepEqual([0, 4, 5].map(map.toNew), [0, 2, 3]);
  assert.deepEqual([2, 3].map(map.toNew), [1, 1], 'a line that no longer exists maps to what replaced it');
  assert.deepEqual([0, 2, 3].map(map.toOld), [0, 4, 5]);
  assert.equal(map.toOld(1), 1);
});

test('lineMap: an edit inside one line, or no edit at all, moves nothing', () => {
  for (const current of [SAVED, SAVED.replace('three', 'three and a half')]) {
    const map = lineMap(SAVED, current);
    assert.deepEqual([0, 3, 5].map(map.toNew), [0, 3, 5]);
    assert.deepEqual([0, 3, 5].map(map.toOld), [0, 3, 5]);
  }
});

test('lineMap: lines between two separate edits keep their exact place', () => {
  // A first comment adds a line at the top of the file and changes a line far below: taken as one
  // replacement of everything between, each line in between was looked up one line off in the PDF.
  const saved = ['% root', '\\section{A}', 'one', 'two', 'three', 'A claim here.', 'after', 'end'].join('\n');
  const current = ['% root', 'DEFINITION', '\\section{A}', 'one', 'two', 'three', 'A \\cmt{claim}{x} here.', 'after', 'end'].join('\n');
  const map = lineMap(saved, current);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(map.toNew), [0, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual([0, 2, 3, 4, 5, 6, 7, 8].map(map.toOld), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(map.toOld(1), 1, 'a line that is new maps to the line that follows it');
});

test('lineMap: lines added, removed and rewritten in several places', () => {
  const current = ['NEW', 'zero', 'two', 'THREE', 'four', 'five', 'six'].join('\n'); // + NEW, - one, three rewritten, + six
  const map = lineMap(SAVED, current);
  assert.deepEqual([0, 2, 3, 4, 5].map(map.toNew), [1, 2, 3, 4, 5]);
  assert.equal(map.toNew(1), 2, 'a removed line maps to the line that took its place');
  assert.deepEqual([1, 2, 3, 4, 5].map(map.toOld), [0, 2, 3, 4, 5]);
  assert.deepEqual([0, 6].map(map.toOld), [0, 5], 'a line added at an end maps to the nearest line there is');
  // Lines removed at the very end: nothing took their place, the last line that is left stands for them.
  const short = lineMap(SAVED, 'zero\none');
  assert.deepEqual([0, 1, 2, 5].map(short.toNew), [0, 1, 1, 1]);
});

test('lineMap: between edits that are too many to tell apart, lines land inside the changed part', () => {
  // A paste of a thousand other lines between two edits: no exact answer is worth the time on every keystroke.
  const body = (prefix) => Array.from({ length: 300 }, (_, i) => `${prefix} ${i}`);
  const saved = ['top', ...body('old'), 'kept', 'bottom'].join('\n');
  const current = ['top', ...body('new'), 'kept', 'BOTTOM'].join('\n');
  const map = lineMap(saved, current);
  assert.equal(map.toNew(0), 0);
  const between = map.toNew(301);
  assert.ok(between >= 1 && between <= 302, `line 301 maps to ${between}`);
});
