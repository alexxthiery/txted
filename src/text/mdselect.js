// Which text of a Markdown document a selection in its preview stands for,
// so that a comment can be put on what is selected there. Pure, no DOM.
//
// Markdown-it says which lines a block came from, not where a word of it is
// in the source. So the block is drawn once more with a mark at every place
// a comment could start or end (mdpreview.js, drawnAlone): where each mark
// lands in the drawing says which place of the source it is. Nothing is
// guessed from the look of the text.
//
// "Drawn text" is what both sides count in: the text of a block as it is
// read, a formula being one character (FORMULA) and the notes of comments
// left out. The page counts it in its elements (ui/mdselection.js), this file
// in the HTML (`drawnText`); a selection is taken only when the two agree.
// White space is not counted: an item of a list with blank lines between its
// items is drawn with other line breaks than the same item read by itself.
//
// A comment starts and ends at the edge of a word, or of a formula, and both
// ends are in the same element of the drawing: a selection that cuts a word,
// a formula, bold text or a link is widened to all of it. A range is answered
// only if a comment on it is drawn as a mark on that text, with nothing else
// changed (`readsBack`): tried with a comment that is not kept.

import { parseComments, commentProblem, formatComment } from './comments.js';
import { withoutSyntaxLine } from './filesyntax.js';
import { ENVIRONMENTS } from './mdmath.js';

/** What a formula counts as in drawn text. */
export const FORMULA = '￼';

export const NOTHING_SELECTED = 'Select the text to comment on first.';
export const NOT_HERE = 'This selection cannot be matched to the text of the file. Comment on it in the source.';
export const NOT_ONE_PART = 'Select text inside one paragraph, list item or table cell.';

const WORD = /[\p{L}\p{N}]+/gu;
const VOID = new Set(['br', 'hr', 'img', 'input', 'col', 'wbr']);
const ENTITY = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
const decoded = (text) => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => ENTITY[entity]);
const inked = (text) => text.replace(/\s/g, '');

/** For a text, the offsets of its characters that are not white space: where the k-th one is, and how many are before an offset. */
function inkOf(text) {
  const at = [];
  const before = new Int32Array(text.length + 1);
  for (let i = 0; i < text.length; i++) {
    before[i] = at.length;
    if (!/\s/.test(text[i])) at.push(i);
  }
  before[text.length] = at.length;
  return { at, before };
}

/**
 * The drawn text of a block, from its HTML (that of mdpreview.js: every tag is closed, every attribute quoted).
 * @param {string} html
 * @returns {{text: string, places: Map<number, {at: number, path: string, code: boolean}>, marks: Map<number, {from: number, to: number}>}}
 *   `places`: for <i data-at="k">, where it is in the text, in which element (equal paths: the same element), and whether in code.
 *   `marks`: the text of comment k.
 */
export function drawnText(html) {
  let text = '';
  const places = new Map();
  const marks = new Map();
  const open = []; // the elements around the current place: {name, id, hides, mark}
  let hidden = 0; // how many of them hold what is not drawn text: a formula, a note
  let elements = 0;
  for (const [part] of html.matchAll(/<[^>]*>|[^<]+/g)) {
    if (part[0] !== '<') {
      if (hidden === 0) text += decoded(part);
      continue;
    }
    if (part[1] === '/') {
      const closed = open.pop();
      if (closed.hides) hidden--;
      if (closed.mark !== null) marks.get(closed.mark).to = text.length;
      continue;
    }
    const name = /^<([A-Za-z][\w-]*)/.exec(part)[1].toLowerCase();
    if (VOID.has(name) || part.endsWith('/>')) continue;
    const place = /^<i data-at="(\d+)">$/.exec(part);
    if (place && hidden === 0) {
      places.set(Number(place[1]), { at: text.length, path: open.map((element) => element.id).join('/'), code: open.some((element) => element.name === 'code') });
    }
    const classes = (/\sclass="([^"]*)"/.exec(part)?.[1] ?? '').split(/\s+/);
    const formula = classes.some((item) => item.startsWith('katex'));
    if (formula && hidden === 0) text += FORMULA;
    const hides = formula || classes.includes('pv-note');
    if (hides) hidden++;
    const mark = classes.includes('pv-cmt') ? Number(/\sdata-cmt="(\d+)"/.exec(part)[1]) : null;
    if (mark !== null) marks.set(mark, { from: text.length, to: text.length });
    open.push({ name, id: elements++, hides, mark });
  }
  return { text, places, marks };
}

// Where a mark would change what the Markdown means, or where a comment would break what is written there:
// no place is asked about inside these, so a selection that touches one takes all of it.
const KEPT_WHOLE = new RegExp([
  /^[ \t>]*:{3,}.*$/, // the line that opens or closes a div
  /^[ \t>]*(?:[-+*][ \t]+)*\d+[.)](?=[ \t])/, // the number of a list item
  /^[ \t]*\[[^\]\n]+\]:.*$/, // the address a link refers to
  /\{[#.][^{}\n]*\}/, // attributes
  /<!--[^]*?-->/, // a label
  /\]\([^()\n]*\)/, // the address of a link or picture
  /<[A-Za-z][A-Za-z0-9+.-]*:[^<>\s]*>/, // an address written out
  /\[[^\]\n]*@[^\]\n]*\]/, // citations
  /\\[A-Za-z@]+\*?(?:[ \t]*(?:\[[^\]\n]*\]|\{[^{}\n]*\}))*/, // a TeX command with what it applies to
].map((pattern) => pattern.source).join('|'), 'gm');

// Where a formula starts or ends: a run of "$", or the \begin and \end of a displayed environment.
const FORMULA_EDGE = String.raw`(?<!\\)\$+|\\(?:begin|end)\{(?:${ENVIRONMENTS})\*?\}`;
// With that, the one or two "`" that code inside a line starts and ends with.
const WHOLE_THING_EDGE = new RegExp('(?<!`)`{1,2}(?!`)|' + FORMULA_EDGE, 'g');

// Punctuation that belongs to the word or formula next to it and means nothing to Markdown there.
const OPENS = '("\'“‘';
const CLOSES = '.,;:!?%)"\'”’…';

/**
 * The places of the source of a block a comment could start or end at: the edges of the words that are in the drawing
 * and of what a formula starts and ends with, and those of the punctuation around either ("(see" and "end." can be
 * selected whole, also where no word follows).
 * @param {string} source
 * @param {string} drawn  the drawn text of the block
 * @param {number} [care]  0: all of them. Some change what the Markdown means in rare text, and are left out with more
 *   care. 1: none around the "*" of bold text and around code; a selection that cuts bold text, or takes code, then has
 *   no place to end at. 2: none at a "$" either ("$5 and $6" is no formula, and would become one); nor has a formula.
 * @returns {number[]} offsets in `source`, ascending
 */
export function placesIn(source, drawn, care = 0) {
  const all = care === 0;
  const whole = [...source.matchAll(KEPT_WHOLE)].map((match) => ({ from: match.index, to: match.index + match[0].length }));
  const touches = (start, end) => whole.some((span) => start < span.to && end > span.from);
  const words = new Set(drawn.match(WORD) ?? []);
  const places = new Set();
  const opens = all ? OPENS + '*' : OPENS;
  const closes = all ? CLOSES + '*' : CLOSES;
  const between = (at) => source[at - 1] === '*' && source[at] === '*'; // inside a run of "*": it must stay one
  const edges = (start, end) => {
    places.add(start).add(end);
    for (let at = start; opens.includes(source[at - 1]) && !touches(at - 1, start); at--) if (!between(at - 1)) places.add(at - 1);
    for (let at = end; closes.includes(source[at]) && !touches(end, at + 1); at++) if (!between(at + 1)) places.add(at + 1);
  };
  for (const match of source.matchAll(WORD)) {
    const end = match.index + match[0].length;
    if (words.has(match[0]) && !touches(match.index, end)) edges(match.index, end);
  }
  if (care < 2) for (const match of source.matchAll(all ? WHOLE_THING_EDGE : new RegExp(FORMULA_EDGE, 'g'))) edges(match.index, match.index + match[0].length);
  return [...places].sort((one, other) => one - other);
}

const TRIED = 4; // ways to place a comment that are drawn and checked before giving up

/**
 * The pairs of places a selection [a, b) can be put between: for each element that has places on both sides, the
 * nearest two. Those that add the least text to the selection first, and among them the outer element: a comment
 * around "**bold**" rather than inside it.
 * @param {{offset: number, at: number, path: string}[]} places  in the order of the source;
 *   `at`, like a and b, counts the characters of the drawn text that are not white space
 * @returns {{start: object, end: object}[]}
 */
function around(places, a, b) {
  const starts = new Map(); // path -> the last place at or before a
  const ends = new Map(); // path -> the first place at or after b
  for (const place of places) {
    if (place.at <= a) starts.set(place.path, place);
    if (place.at >= b && !ends.has(place.path)) ends.set(place.path, place);
  }
  const pairs = [];
  for (const [path, start] of starts) {
    const end = ends.get(path);
    if (end && start.offset < end.offset) pairs.push({ start, end, added: (a - start.at) + (end.at - b), depth: path.split('/').length });
  }
  return pairs.sort((one, other) => one.added - other.added || one.depth - other.depth);
}

/** `range` of `text` without the white space at its ends. */
function trimmed(text, { from, to }) {
  const written = text.slice(from, to);
  return { from: from + (written.length - written.trimStart().length), to: to - (written.length - written.trimEnd().length) };
}

/**
 * The source text a selection in the drawing of a block stands for.
 * @param {object} options
 * @param {{drawnAlone: Function}} options.renderer  of mdpreview.js, which has rendered `text`
 * @param {string} options.text    the document
 * @param {import('./comments.js').Syntax} options.syntax  the comment syntax of the file
 * @param {{from: number, to: number}} options.block  the lines of the block
 * @param {string} options.drawn   its drawn text, as the page counts it
 * @param {number} options.a       the selection in `drawn`: [a, b)
 * @param {number} options.b
 * @returns {{from: number, to: number, a: number, b: number} | {problem: string}}
 *   the text to comment on (offsets in `text`) and what it is in `drawn`: the selection, widened where it had to be.
 *   A range that touches a comment, or that the syntax cannot be written around, is answered as it is: adding a comment
 *   there is refused for that reason, by what adds it.
 */
export function sourceOfSelection({ renderer, text, syntax, block, drawn, a, b }) {
  const ink = inkOf(drawn);
  if (ink.before[a] >= ink.before[b]) return { problem: NOTHING_SELECTED };

  const lines = text.split('\n');
  const from = lines.slice(0, block.from).reduce((sum, line) => sum + line.length + 1, 0);
  const source = lines.slice(block.from, block.to).join('\n');
  // With every place first; with more care when the drawing is another with them: one of them changed what the Markdown means.
  let asked;
  let found;
  for (const care of [0, 1, 2]) {
    asked = placesIn(source, drawn, care);
    found = drawnText(renderer.drawnAlone(source, syntax, asked));
    if (inked(found.text) === inked(drawn)) break;
    if (care === 2) return { problem: NOT_HERE }; // the page counts differently, or these lines are not drawn by themselves as they are in the document
  }
  const { before } = inkOf(found.text);
  // Code is left out: a comment written inside it is code.
  const places = asked.flatMap((offset, k) => (found.places.has(k) && !found.places.get(k).code ? [{ offset, ...found.places.get(k), at: before[found.places.get(k).at] }] : []));
  const pairs = around(places, ink.before[a], ink.before[b]);
  // Places inside the selection and none around it: its ends are in two parts. None at all: what is drawn there is
  // not text of these lines that a comment can be put on (the title of a box, made from its attributes; code).
  if (pairs.length === 0) return { problem: places.some((place) => place.at > ink.before[a] && place.at < ink.before[b]) ? NOT_ONE_PART : NOT_HERE };

  const comments = parseComments(withoutSyntaxLine(text, 'md'), syntax);
  for (const { start, end } of pairs.slice(0, TRIED)) {
    const range = trimmed(source, { from: start.offset, to: end.offset });
    if (range.from >= range.to || start.at >= end.at) continue;
    const answer = { from: from + range.from, to: from + range.to, a: ink.at[start.at], b: ink.at[end.at - 1] + 1 };
    const written = source.slice(range.from, range.to);
    if (comments.some((comment) => answer.from < comment.to && answer.to > comment.from) || commentProblem(written, 'x', syntax)) return answer;
    const commented = source.slice(0, range.from) + formatComment(written, 'x', syntax) + source.slice(range.to);
    if (readsBack({ renderer, source: commented, syntax, at: range.from, expected: drawn.slice(answer.a, answer.b), drawn })) return answer;
  }
  return { problem: NOT_HERE };
}

/**
 * Whether a comment put on a selection in the preview is drawn as what was selected.
 * @param {object} options
 * @param {{drawnAlone: Function}} options.renderer  as for sourceOfSelection
 * @param {string} options.source    the source of the block with the comment in it
 * @param {import('./comments.js').Syntax} options.syntax  the syntax the comment is written in
 * @param {number} options.at        where the comment starts in `source`
 * @param {string} options.expected  the drawn text it was put on
 * @param {string} options.drawn     the drawn text of the block before
 * @returns {boolean}
 */
export function readsBack({ renderer, source, syntax, at, expected, drawn }) {
  const index = parseComments(source, syntax).findIndex((comment) => comment.from === at);
  const now = drawnText(renderer.drawnAlone(source, syntax));
  const mark = now.marks.get(index);
  return mark !== undefined && inked(now.text.slice(mark.from, mark.to)) === inked(expected) && inked(now.text) === inked(drawn);
}
