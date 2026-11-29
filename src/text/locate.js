// Positions between a document and its rendered blocks. Pure, no DOM.
// A block is {from, to}: the source lines [from, to), 0-based, it was rendered from.
// Used by any preview that renders a document as a list of blocks.

/**
 * Index of the block that holds source line `line`. A line between two blocks
 * (a blank line) counts for the block before it. -1 when there is none.
 * @param {{from: number, to: number}[]} blocks  in document order
 */
export function blockAtLine(blocks, line) {
  let low = 0;
  let high = blocks.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (blocks[middle].from <= line) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

/**
 * The smallest redraw that turns the block list `oldKeys` into `newKeys`:
 * remove `remove` blocks at index `start`, then insert the new blocks
 * [start, insertEnd) there. Blocks before and after are left untouched.
 * @param {string[]} oldKeys  one key per block currently shown
 * @param {string[]} newKeys  one key per block wanted
 * @returns {{start: number, remove: number, insertEnd: number}}
 */
export function patchPlan(oldKeys, newKeys) {
  const limit = Math.min(oldKeys.length, newKeys.length);
  let start = 0;
  while (start < limit && oldKeys[start] === newKeys[start]) start++;
  let same = 0; // equal blocks at the end, not counting those already matched at the start
  while (same < limit - start && oldKeys[oldKeys.length - 1 - same] === newKeys[newKeys.length - 1 - same]) same++;
  return { start, remove: oldKeys.length - start - same, insertEnd: newKeys.length - same };
}

/**
 * Where `word` starts in `source`, choosing among several occurrences the one
 * closest to `ratio` (0 = start of the block, 1 = its end). -1 if absent.
 */
export function offsetOfWord(source, word, ratio) {
  if (!word) return -1;
  let best = -1;
  let bestDistance = Infinity;
  for (let index = source.indexOf(word); index !== -1; index = source.indexOf(word, index + 1)) {
    const distance = Math.abs(index / source.length - ratio);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * Roughly how many lines of text a block takes on screen: each source line
 * wraps every `charsPerLine` characters. Used to size the placeholder of a
 * block that has not been drawn yet.
 * @param {string[]} sourceLines
 */
export function visualLines(sourceLines, charsPerLine) {
  let total = 0;
  for (const line of sourceLines) total += Math.max(1, Math.ceil(line.length / charsPerLine));
  return total;
}
