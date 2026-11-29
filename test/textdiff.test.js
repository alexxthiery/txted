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
