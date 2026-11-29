import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitRatio, LAYOUTS } from '../src/ui/preview.js';

test('splitRatio: the divider follows the pointer between the two panes', () => {
  // Panes span 100..1100 px; the ratio is the share of that width given to the source.
  assert.equal(splitRatio(600, 100, 1000), 0.5);
  assert.equal(splitRatio(400, 100, 1000), 0.3);
  assert.equal(splitRatio(850, 100, 1000), 0.75);
});

test('splitRatio: neither pane can be dragged shut', () => {
  // A pane a few pixels wide is unusable and hard to grab back.
  assert.equal(splitRatio(110, 100, 1000), 0.15);
  assert.equal(splitRatio(-500, 100, 1000), 0.15);
  assert.equal(splitRatio(1090, 100, 1000), 0.85);
  assert.equal(splitRatio(5000, 100, 1000), 0.85);
});

test('splitRatio: a pane area with no width gives an even split, not NaN', () => {
  assert.equal(splitRatio(300, 100, 0), 0.5);
});

test('the three layouts are source, split and preview', () => {
  assert.deepEqual(LAYOUTS, ['source', 'split', 'preview']);
});
