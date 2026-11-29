import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draggedWidth } from '../src/ui/resize.js';

const LIMITS = { min: 160, max: 600 };

test('draggedWidth: a panel on the left grows as its right edge is dragged right', () => {
  // The sidebar starts at x = 0; its edge is where the pointer is.
  assert.equal(draggedWidth(300, { left: 0, right: 1400 }, 'left', LIMITS), 300);
  assert.equal(draggedWidth(450, { left: 20, right: 1400 }, 'left', LIMITS), 430);
});

test('draggedWidth: a panel on the right grows as its left edge is dragged left', () => {
  assert.equal(draggedWidth(1000, { left: 0, right: 1400 }, 'right', LIMITS), 400);
  assert.equal(draggedWidth(1200, { left: 0, right: 1400 }, 'right', LIMITS), 200);
});

test('draggedWidth: a panel can be neither dragged shut nor over the whole window', () => {
  // A sliver cannot be grabbed again; a panel over everything hides the document.
  assert.equal(draggedWidth(10, { left: 0, right: 1400 }, 'left', LIMITS), 160);
  assert.equal(draggedWidth(1390, { left: 0, right: 1400 }, 'left', LIMITS), 600);
  assert.equal(draggedWidth(1399, { left: 0, right: 1400 }, 'right', LIMITS), 160);
  assert.equal(draggedWidth(-50, { left: 0, right: 1400 }, 'right', LIMITS), 600);
});

test('draggedWidth: whole pixels, so a stored width reads back the same', () => {
  assert.equal(draggedWidth(300.6, { left: 0, right: 1400 }, 'left', LIMITS), 301);
});
