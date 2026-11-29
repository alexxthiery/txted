import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockAtLine, patchPlan, offsetOfWord, visualLines } from '../src/text/locate.js';

// Blocks as the renderer returns them: source lines [from, to), 0-based.
const BLOCKS = [{ from: 0, to: 1 }, { from: 2, to: 5 }, { from: 6, to: 7 }, { from: 9, to: 12 }];

test('blockAtLine finds the block that holds a source line', () => {
  // Moving the cursor in the source must light up the matching rendered block.
  assert.equal(blockAtLine(BLOCKS, 0), 0);
  assert.equal(blockAtLine(BLOCKS, 2), 1);
  assert.equal(blockAtLine(BLOCKS, 4), 1); // last line of a block
  assert.equal(blockAtLine(BLOCKS, 6), 2);
  assert.equal(blockAtLine(BLOCKS, 11), 3);
});

test('blockAtLine: a blank line between blocks belongs to the block before it', () => {
  assert.equal(blockAtLine(BLOCKS, 1), 0);
  assert.equal(blockAtLine(BLOCKS, 5), 1);
  assert.equal(blockAtLine(BLOCKS, 8), 2);
  assert.equal(blockAtLine(BLOCKS, 50), 3); // past the end
});

test('blockAtLine: before the first block, or with no blocks, there is nothing to show', () => {
  assert.equal(blockAtLine([{ from: 3, to: 4 }], 1), -1);
  assert.equal(blockAtLine([], 0), -1);
});

// What the page does with a plan: drop `remove` elements at `start`, insert the new blocks [start, insertEnd).
const applyPlan = (oldKeys, newKeys, plan) => [...oldKeys.slice(0, plan.start), ...newKeys.slice(plan.start, plan.insertEnd), ...oldKeys.slice(plan.start + plan.remove)];

test('patchPlan redraws only the blocks that changed', () => {
  // Typing in one paragraph of a long document must not rebuild the others.
  assert.deepEqual(patchPlan(['a', 'b', 'c', 'd'], ['a', 'B', 'c', 'd']), { start: 1, remove: 1, insertEnd: 2 });
  assert.deepEqual(patchPlan(['a', 'b', 'c'], ['a', 'x', 'y', 'b', 'c']), { start: 1, remove: 0, insertEnd: 3 });
  assert.deepEqual(patchPlan(['a', 'b', 'c', 'd'], ['a', 'd']), { start: 1, remove: 2, insertEnd: 1 });
  assert.deepEqual(patchPlan([], ['a', 'b']), { start: 0, remove: 0, insertEnd: 2 });
  assert.deepEqual(patchPlan(['a', 'b'], []), { start: 0, remove: 2, insertEnd: 0 });
});

test('patchPlan: nothing to do when nothing changed', () => {
  assert.deepEqual(patchPlan(['a', 'b'], ['a', 'b']), { start: 2, remove: 0, insertEnd: 2 });
});

test('patchPlan: applying the plan always yields the new list', () => {
  // Identical blocks (repeated paragraphs, separators) make prefix and suffix overlap.
  const cases = [
    [['a', 'a'], ['a']], [['a'], ['a', 'a']], [['a', 'b', 'a', 'b'], ['a', 'b']], [['x', 'x', 'x'], ['x', 'y', 'x', 'x']],
    [['a', 'b', 'c'], ['c', 'b', 'a']], [['a', 'b'], ['b', 'a', 'b']], [[], []], [['p', 'q', 'r'], ['p', 'q', 'r', 's']],
  ];
  for (const [oldKeys, newKeys] of cases) {
    const plan = patchPlan(oldKeys, newKeys);
    assert.deepEqual(applyPlan(oldKeys, newKeys, plan), newKeys, JSON.stringify([oldKeys, newKeys, plan]));
    assert.ok(plan.remove >= 0 && plan.insertEnd >= plan.start, JSON.stringify(plan));
  }
});

test('offsetOfWord finds where a clicked word sits in the source of its block', () => {
  // A click in the preview should land on the word, not just on the paragraph.
  const source = 'The **quick** brown fox jumps over the lazy dog.';
  assert.equal(offsetOfWord(source, 'quick', 0.1), 6);
  assert.equal(offsetOfWord(source, 'dog', 0.95), source.indexOf('dog'));
});

test('offsetOfWord: of several occurrences, the one nearest to the click wins', () => {
  // `ratio` is how far into the rendered block the click was (0 = start, 1 = end).
  const source = 'the cat and the dog and the bird';
  assert.equal(offsetOfWord(source, 'the', 0.0), 0);
  assert.equal(offsetOfWord(source, 'the', 0.45), 12);
  assert.equal(offsetOfWord(source, 'the', 1.0), 24);
});

test('offsetOfWord: a word that is not in the source gives -1', () => {
  // Rendered math and the source differ ("x²" versus "x^2"): the caller falls back to the line.
  assert.equal(offsetOfWord('Let $x^2$ be given.', 'x²', 0.3), -1);
  assert.equal(offsetOfWord('anything', '', 0.5), -1);
});

test('visualLines estimates how many lines a block takes once wrapped', () => {
  // Blocks that are not drawn yet get a placeholder of about the right height,
  // so the scrollbar is meaningful and the page does not jump much when they appear.
  assert.equal(visualLines(['short line'], 72), 1);
  assert.equal(visualLines(['x'.repeat(72)], 72), 1);
  assert.equal(visualLines(['x'.repeat(73)], 72), 2);
  assert.equal(visualLines(['x'.repeat(300)], 72), 5);
  assert.equal(visualLines(['- item a', '- item b', '- item c'], 72), 3);
  assert.equal(visualLines(['', ''], 72), 2); // empty lines still take room
  assert.ok(visualLines(['x'.repeat(300)], 40) > visualLines(['x'.repeat(300)], 80)); // narrower pane, more lines
});
