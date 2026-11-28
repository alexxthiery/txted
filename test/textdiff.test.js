import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedRange } from '../src/textdiff.js';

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
