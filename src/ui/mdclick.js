// Where in the source of a Markdown block a click on its drawing leads: the
// clicked word, or the TeX of the clicked formula, found again in the source.
// DOM reads only; choosing among several occurrences is locate.js.

import { offsetOfWord } from '../text/locate.js';

/** The text node and offset under a click; browsers offer one of two functions for this. */
function caretAt(event) {
  if (document.caretPositionFromPoint) {
    const position = document.caretPositionFromPoint(event.clientX, event.clientY);
    return position && { node: position.offsetNode, offset: position.offset };
  }
  const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
  return range && { node: range.startContainer, offset: range.startOffset };
}

/** The word around `offset` in `text`, and how far into it the offset is. */
function wordAround(text, offset) {
  const isWord = (char) => char !== undefined && /[\p{L}\p{N}_]/u.test(char);
  let start = offset;
  let end = offset;
  while (isWord(text[start - 1])) start--;
  while (isWord(text[end])) end++;
  return { word: text.slice(start, end), inside: offset - start };
}

/**
 * @param {MouseEvent} event      a click inside `element`
 * @param {HTMLElement} element   the drawn block
 * @param {string} source         the source lines the block was rendered from
 * @returns {{line: number, column: number} | null}  the place of the click in `source` (line counted from
 *   the block's first line, both 0-based); null when the clicked word cannot be found there
 */
export function clickedWord(event, element, source) {
  const caret = caretAt(event);
  if (!caret || !element.contains(caret.node)) return null;
  const formula = event.target.closest('.katex')?.querySelector('annotation')?.textContent;
  const clicked = formula
    ? { word: formula, inside: 0 }
    : caret.node.nodeType === Node.TEXT_NODE ? wordAround(caret.node.data, caret.offset) : { word: '', inside: 0 };
  // Among several occurrences of the word, the one about as far into the source as the click is into the drawing.
  const before = document.createRange();
  before.setStart(element, 0);
  before.setEnd(caret.node, caret.offset);
  const ratio = before.toString().length / Math.max(1, element.textContent.length);
  const found = offsetOfWord(source, clicked.word, ratio);
  if (found === -1) return null;
  const linesBefore = source.slice(0, found).split('\n');
  return { line: linesBefore.length - 1, column: linesBefore.at(-1).length + clicked.inside };
}
