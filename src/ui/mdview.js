// Markdown previewer: draws the blocks of mdpreview.js into a container and
// maps between them and source lines. DOM only; rendering and positions are
// the pure functions of mdpreview.js and locate.js; mdclick.js finds the
// clicked word.
//
// A previewer is what the preview pane (preview.js) works with:
//   update(text)       redraw for this document text
//   positionAt(event)  {line, column} in the source for a click (0-based), or null
//   commentAt(event)   index of the comment that was clicked, or null
//   reveal(line)       mark the part for a source line and bring it into view
//   topLine()          source line shown at the top of the pane, or null
//   scrollToLine(line) put the part for a source line at the top of the pane
// Another kind of preview (a PDF for LaTeX) implements the same six functions.
// This one has a seventh, for a comment on what is selected in the preview:
//   selected(range)    the text of the document a selection stands for, where to show
//                      the comment box and what to call when it is gone; or {problem}
//
// Only the blocks near the visible part of the pane are drawn. Every block has
// an element, but far ones are empty placeholders of about the right height.
// Drawing a whole 1 MB document made 670,000 page elements: seconds to open,
// slow scrolling, and slower typing in the source next to it.

import 'katex/dist/katex.min.css';
import { createMarkdownRenderer } from '../text/mdpreview.js';
import { blockAtLine, patchPlan, visualLines } from '../text/locate.js';
import { clickedWord } from './mdclick.js';
import { drawnIn } from './mdselection.js';
import { sourceOfSelection, NOT_ONE_PART } from '../text/mdselect.js';
import { imageAddress, linkTarget } from '../text/links.js';
import { followLinksIn } from './followlink.js';
import { el } from './dom.js';

const DRAW_MARGIN_PX = 1500; // blocks this close to the visible part are drawn ahead of scrolling
const DRAW_AT_ONCE = 20; // after an edit, at most this many new blocks are drawn without waiting
const CHAR_PX = 8; // rough width of a character, for placeholder heights only
const CHOSEN = 'pv-chosen'; // the highlight on the text a comment is being typed for (markdown.css)

/**
 * @param {HTMLElement} container  scrollable element that receives one child per block
 * @param {() => import('../text/comments.js').Syntax} getSyntax  comment syntax in use
 * @param {object} context
 * @param {string} context.path  the open document: links and pictures are relative to it
 * @param {(file: string, line: number) => void} context.jump  open another file in this tab
 */
export function createMarkdownView(container, getSyntax, { path, jump }) {
  const renderer = createMarkdownRenderer({ imageUrl: (src) => imageAddress(src, path) });
  followLinksIn(container, path, jump); // a click on a link follows it, and is not a jump to the source
  let blocks = [];
  let lines = [];
  let shown = ''; // the text the blocks were rendered from
  const drawn = new WeakSet(); // elements that hold their block's html
  let heights = new Map(); // block key -> height in px, measured the last time it was drawn

  const indexOf = (element) => Array.prototype.indexOf.call(container.children, element);

  function draw(element, block) {
    if (drawn.has(element)) return;
    // The html comes from mdpreview.js, which escapes everything taken from the document.
    element.innerHTML = block.html;
    element.style.height = '';
    drawn.add(element);
  }

  /** Empty a far-away block, leaving a placeholder of exactly its size. */
  function undraw(element, key, height) {
    heights.set(key, height);
    element.style.height = `${height}px`;
    element.replaceChildren();
    drawn.delete(element);
  }

  /** Index of the first block that reaches below the top edge of the pane; -1 when there is none. */
  function firstInView() {
    let low = 0;
    let high = container.children.length - 1;
    let first = -1;
    while (low <= high) { // blocks are stacked top to bottom: binary search
      const middle = (low + high) >> 1;
      const element = container.children[middle];
      if (element.offsetTop + element.offsetHeight > container.scrollTop) {
        first = middle;
        high = middle - 1;
      } else {
        low = middle + 1;
      }
    }
    return first;
  }

  /** A block the reader can see: the one that holds the cursor when it is in view, else the one at the top of the pane. */
  function blockInView() {
    const here = container.querySelector('.pv-here');
    const box = here?.getBoundingClientRect();
    const pane = container.getBoundingClientRect();
    return box && box.bottom > pane.top && box.top < pane.bottom ? here : container.children[firstInView()];
  }

  const observer = new IntersectionObserver((reports) => {
    const selection = document.getSelection();
    // A block that came near and left again before this ran is reported twice: only where it is now counts.
    const entries = [...new Map(reports.map((entry) => [entry.target, entry])).values()];
    // Measure everything first, then change the page: mixing the two makes the browser lay out repeatedly.
    const leaving = entries
      .filter((entry) => !entry.isIntersecting && drawn.has(entry.target) && !entry.target.contains(selection.anchorNode))
      .map((entry) => ({ element: entry.target, index: indexOf(entry.target), height: entry.target.offsetHeight }))
      .filter((item) => item.index !== -1);
    const steady = blockInView();
    const top = steady?.getBoundingClientRect().top;
    for (const { element, index, height } of leaving) undraw(element, blocks[index].key, height);
    for (const entry of entries) {
      const index = entry.isIntersecting ? indexOf(entry.target) : -1;
      if (index !== -1) draw(entry.target, blocks[index]);
    }
    // A drawn block is rarely as tall as its placeholder was: what is being read must not move because of it.
    if (steady) container.scrollTop += steady.getBoundingClientRect().top - top;
  }, { root: container, rootMargin: `${DRAW_MARGIN_PX}px 0px` });

  function update(text) {
    const started = performance.now();
    const next = renderer.render(text, getSyntax());
    const rendered = performance.now();
    lines = text.split('\n');
    shown = text;

    // Placeholder size for a block not drawn yet: its last measured height, else a guess from its text.
    const width = container.firstElementChild?.clientWidth || container.clientWidth;
    const charsPerLine = Math.max(20, Math.floor(width / CHAR_PX));
    const lineHeight = parseFloat(getComputedStyle(container).lineHeight) || 24;
    const placeholder = (block) => heights.get(block.key) ?? (visualLines(lines.slice(block.from, block.to), charsPerLine) + 0.6) * lineHeight;

    const plan = patchPlan(blocks.map((block) => block.key), next.map((block) => block.key));
    let replacesDrawn = false;
    for (let i = 0; i < plan.remove; i++) {
      const old = container.children[plan.start];
      replacesDrawn ||= drawn.has(old);
      observer.unobserve(old);
      old.remove();
    }
    const following = container.children[plan.start] ?? null;
    for (let i = plan.start; i < plan.insertEnd; i++) {
      const element = el('div', { className: `pv-block${next[i].part ? ' pv-part' : ''}${next[i].first ? ' pv-first' : ''}` });
      element.style.height = `${placeholder(next[i])}px`;
      container.insertBefore(element, following);
      // The block being edited is on screen: draw its new version now, or it would blink empty for a frame.
      if (replacesDrawn && i - plan.start < DRAW_AT_ONCE) draw(element, next[i]);
      observer.observe(element);
    }
    blocks = next;
    if (heights.size > 2 * blocks.length + 100) { // forget blocks that no longer exist
      const current = new Set(blocks.map((block) => block.key));
      heights = new Map([...heights].filter(([key]) => current.has(key)));
    }
    // Visible in the browser's performance tools, and through performance.getEntriesByName().
    performance.measure('txted:preview-render', { start: started, end: rendered });
    performance.measure('txted:preview-patch', { start: rendered, end: performance.now() });
  }

  function blockOf(event) {
    const element = event.target.closest?.('.pv-block');
    const index = element ? indexOf(element) : -1;
    return index === -1 ? null : { element, block: blocks[index] };
  }

  function positionAt(event) {
    const hit = blockOf(event);
    if (!hit) return null;
    const { element, block } = hit;
    // A link to a place in the document ([1](#ref-1)) leads to that place.
    const link = event.target.closest('a[href]');
    const target = link && linkTarget(link.getAttribute('href'), path);
    const named = target?.kind === 'here' ? renderer.lineOf(target.id) : null;
    if (named !== null) return { line: named, column: 0 };
    // The clicked word when it can be found in the block's source, else the start of the clicked part (a list item, a table row).
    const part = event.target.closest('[data-l]');
    const place = clickedWord(event, element, lines.slice(block.from, block.to).join('\n')) ?? { line: part ? Number(part.dataset.l) : 0, column: 0 };
    return { line: block.from + place.line, column: place.column };
  }

  function commentAt(event) {
    const marked = blockOf(event) && event.target.closest('[data-cmt]');
    return marked ? Number(marked.dataset.cmt) : null;
  }

  const blockAround = (node) => (node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement)?.closest('.pv-block');

  function selected(range) {
    const element = blockAround(range.startContainer);
    const index = element ? indexOf(element) : -1;
    if (index === -1 || element !== blockAround(range.endContainer)) return { problem: NOT_ONE_PART };
    const drawn = drawnIn(element);
    const found = sourceOfSelection({
      renderer,
      text: shown,
      syntax: getSyntax(),
      block: blocks[index],
      drawn: drawn.text,
      a: drawn.offsetOf(range.startContainer, range.startOffset, false),
      b: drawn.offsetOf(range.endContainer, range.endOffset, true),
    });
    if (found.problem) return found;
    // What the comment will be on, which may be more than was selected: shown while the comment is typed, when the
    // selection itself is gone (it moves into the box). A browser without highlights shows nothing.
    const chosen = drawn.rangeOf(found.a, found.b);
    window.CSS?.highlights?.set(CHOSEN, new window.Highlight(chosen));
    const boxes = chosen.getClientRects();
    const last = boxes[boxes.length - 1] ?? chosen.getBoundingClientRect();
    return {
      range: { from: found.from, to: found.to },
      anchor: { left: last.right, top: last.top, bottom: last.bottom },
      done: () => window.CSS?.highlights?.delete(CHOSEN),
    };
  }

  function reveal(line) {
    container.querySelector('.pv-here')?.classList.remove('pv-here');
    const index = blockAtLine(blocks, line);
    if (index === -1) return;
    const element = container.children[index];
    draw(element, blocks[index]); // it may still be a placeholder
    element.classList.add('pv-here');
    // Inside a long block (a list, a table), aim at the part that starts on or just above the line.
    let target = element;
    for (const part of element.querySelectorAll('[data-l]')) {
      if (blocks[index].from + Number(part.dataset.l) <= line) target = part;
    }
    const box = target.getBoundingClientRect();
    const pane = container.getBoundingClientRect();
    if (box.top < pane.top || box.bottom > pane.bottom) target.scrollIntoView({ block: 'center' });
  }

  /** Source line of the first block visible at the top of the pane; null when there is nothing. */
  function topLine() {
    const first = firstInView();
    return first === -1 ? null : blocks[first].from;
  }

  /** Put the block that holds source line `line` at the top of the pane. */
  function scrollToLine(line) {
    const index = blockAtLine(blocks, line);
    if (index === -1) return;
    draw(container.children[index], blocks[index]);
    container.scrollTop = index === 0 ? 0 : container.children[index].offsetTop; // the first block keeps the margin above it
  }

  return { update, positionAt, commentAt, selected, reveal, topLine, scrollToLine };
}
