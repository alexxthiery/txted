// The drawn text of a block of the Markdown preview, counted in its elements:
// where a point of a selection is in it, and which part of the page a stretch
// of it is. DOM reads only; what "drawn text" is, and which source text a
// stretch of it stands for, is ../text/mdselect.js.

import { FORMULA } from '../text/mdselect.js';

const isFormula = (element) => [...element.classList].some((name) => name.startsWith('katex'));

/** The pieces of drawn text in `root`, in order: a text node, or a formula (one character). Notes of comments are left out. */
function piecesOf(root) {
  const pieces = [];
  let length = 0;
  const add = (node, formula, size) => {
    pieces.push({ node, formula, from: length, to: length + size });
    length += size;
  };
  (function read(parent) {
    for (const node of parent.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) add(node, false, node.data.length);
      else if (node.nodeType !== Node.ELEMENT_NODE || node.classList.contains('pv-note')) continue;
      else if (isFormula(node)) add(node, true, 1);
      else read(node);
    }
  })(root);
  return pieces;
}

/**
 * @param {HTMLElement} element  a drawn block
 * @returns {{text: string, offsetOf: (node: Node, offset: number, end: boolean) => number, rangeOf: (a: number, b: number) => Range}}
 *   `offsetOf`: where a point of the page (as a Range gives it) is in the text; inside a formula, its start, or its end with `end`.
 *   `rangeOf`: the part of the page that is text[a, b), a < b.
 */
export function drawnIn(element) {
  const pieces = piecesOf(element);
  const text = pieces.map((piece) => (piece.formula ? FORMULA : piece.node.data)).join('');

  function offsetOf(node, offset, end) {
    const inside = pieces.find((piece) => piece.node === node || (piece.formula && piece.node.contains(node)));
    if (inside) return inside.formula ? (end ? inside.to : inside.from) : inside.from + offset;
    // Between elements, or in what is not drawn text: where the next piece starts.
    const point = document.createRange();
    point.setStart(node, offset);
    const next = pieces.find((piece) => point.comparePoint(piece.node, 0) >= 0);
    return next ? next.from : text.length;
  }

  function rangeOf(a, b) {
    const range = document.createRange();
    const first = pieces.find((piece) => piece.to > a);
    const last = pieces.findLast((piece) => piece.from < b);
    if (first.formula) range.setStartBefore(first.node);
    else range.setStart(first.node, a - first.from);
    if (last.formula) range.setEndAfter(last.node);
    else range.setEnd(last.node, b - last.from);
    return range;
  }

  return { text, offsetOf, rangeOf };
}
