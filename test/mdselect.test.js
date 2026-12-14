import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMarkdownRenderer } from '../src/text/mdpreview.js';
import { drawnText, sourceOfSelection, FORMULA as F, NOT_HERE, NOT_ONE_PART, NOTHING_SELECTED } from '../src/text/mdselect.js';
import { formatComment } from '../src/text/comments.js';
import { MD } from './helpers.js';

// A formula drawn as what the page's count takes for one: an element whose class starts with "katex".
const formula = () => '<span class="katex"><span class="katex-html">drawn</span></span>';

/**
 * What a comment on `picked`, a stretch of the drawing of `source`, is written on: that text of the source,
 * or the reason why it is refused. `picked` is found in the drawn text of the first block that has it.
 */
function chosen(source, picked) {
  const renderer = createMarkdownRenderer({ renderMath: formula });
  for (const block of renderer.render(source, MD)) {
    const drawn = drawnText(block.html).text;
    const a = drawn.indexOf(picked);
    if (a === -1) continue;
    const found = sourceOfSelection({ renderer, text: source, syntax: MD, block, drawn, a, b: a + picked.length });
    return found.problem ?? source.slice(found.from, found.to);
  }
  throw new Error(`${JSON.stringify(picked)} is not drawn`);
}

test('the drawn text of a block: its text, a formula as one character, the notes of comments left out', () => {
  // The page counts the same in its elements; a selection is taken only when both counts agree.
  const html = '<p>A &amp; B <span class="katex"><span>x</span><svg><path d="M0"/></svg></span> and <mark class="pv-cmt" data-cmt="3">this</mark><span class="pv-note" data-cmt="3">a note</span>.<br><i data-at="7"></i><code>c<i data-at="8"></i></code></p>\n';
  const found = drawnText(html);
  assert.equal(found.text, `A & B ${F} and this.c\n`);
  assert.deepEqual(found.marks.get(3), { from: 12, to: 16 });
  assert.equal(found.places.get(7).at, 17);
  assert.equal(found.places.get(7).code, false);
  assert.equal(found.places.get(8).code, true, 'a place inside code is known as such: no comment starts or ends there');
  assert.notEqual(found.places.get(7).path, found.places.get(8).path);
});

test('selected words are that text of the source; a selection that cuts words is widened to them', () => {
  // A bug would write the comment on other text than the one the user saw selected.
  const source = 'The estimator is biased here, and the second estimator is not.';
  assert.equal(chosen(source, 'estimator is'), 'estimator is');
  assert.equal(chosen(source, 'stimator i'), 'estimator is');
  assert.equal(chosen(source, ' biased '), 'biased', 'white space around the selection is not part of it');
  const second = 'second estimator';
  const renderer = createMarkdownRenderer({ renderMath: formula });
  const [block] = renderer.render(source, MD);
  const drawn = drawnText(block.html).text;
  const a = drawn.indexOf(second) + 'second '.length;
  const found = sourceOfSelection({ renderer, text: source, syntax: MD, block, drawn, a, b: a + 'estimator'.length });
  assert.equal(found.from, source.lastIndexOf('estimator'), 'of two equal words, the one that was selected');
  assert.deepEqual([found.a, found.b], [a, a + 'estimator'.length], 'and the answer says which stretch of the drawing it is');
  assert.equal(sourceOfSelection({ renderer, text: source, syntax: MD, block, drawn, a: 3, b: 4 }).problem, NOTHING_SELECTED);
});

test('punctuation next to a word can be part of the selection, also where no word follows', () => {
  // Without a place after the last full stop, selecting a whole sentence was refused.
  assert.equal(chosen('It ends here.', 'ends here.'), 'ends here.');
  assert.equal(chosen('Text (see above) and more.', '(see above)'), '(see above)');
  assert.equal(chosen('| Asset | Volatility |\n|---|---:|\n| bonds | 7.0% |', '7.0%'), '7.0%');
});

test('a selection that cuts bold text or a link takes all of it; one inside stays inside', () => {
  // A comment that starts inside "**bold**" and ends outside would leave the markers unpaired.
  const bold = 'A **bold claim** is made here.';
  assert.equal(chosen(bold, 'bold claim'), '**bold claim**');
  assert.equal(chosen(bold, 'claim is'), '**bold claim** is');
  assert.equal(chosen(bold, 'claim'), 'claim');
  assert.equal(chosen('- **estimated**: the loadings', 'estimated:'), '**estimated**:', 'also where the bold text starts the item');
  const link = 'See [the paper](https://example.org/the_paper "the paper") now.';
  assert.equal(chosen(link, 'the paper'), '[the paper](https://example.org/the_paper "the paper")');
  assert.equal(chosen(link, 'paper now'), '[the paper](https://example.org/the_paper "the paper") now');
  assert.equal(chosen('See [the docs][d] now.\n\n[d]: https://example.org/docs', 'docs now'), '[the docs][d] now', 'a link whose address is given elsewhere');
  assert.equal(chosen('An _old idea_ again.', 'old idea'), 'old idea', 'inside "_", where a comment around it would undo the emphasis');
});

test('a formula is taken whole, in a line or displayed, with "$$" or as an environment', () => {
  // A comment on a part of a formula is the placement that stops a Pandoc build.
  const line = 'with rate $\\frac{a}{\\sqrt{b}}$ overall, at most.';
  assert.equal(chosen(line, F), '$\\frac{a}{\\sqrt{b}}$');
  assert.equal(chosen(line, `rate ${F} overall`), 'rate $\\frac{a}{\\sqrt{b}}$ overall');
  assert.equal(chosen(line, `${F} overall,`), '$\\frac{a}{\\sqrt{b}}$ overall,');
  assert.equal(chosen('Before.\n\n$$\nE\n=\nmc^2\n$$\n\nAfter.', F), '$$\nE\n=\nmc^2\n$$');
  assert.equal(chosen('Before, and then\n$$\nE = mc^2\n$$', F), '$$\nE = mc^2\n$$', 'one that follows a line of text directly');
  assert.equal(chosen('\\begin{align}\na &= b \\\\\nc &= d\n\\end{align}', F), '\\begin{align}\na &= b \\\\\nc &= d\n\\end{align}');
  assert.equal(chosen('It costs $5 and $6 today.', 'costs $5'), 'costs $5', 'dollar signs that are no formula stay text');
});

test('what a comment would break is taken whole: a citation, a TeX command, code', () => {
  assert.equal(chosen('As shown in [@smith2020, p. 3] before.', 'smith2020'), '[@smith2020, p. 3]');
  assert.equal(chosen('By \\eqref{eq:energy} it holds.', 'energy'), '\\eqref{eq:energy}');
  assert.equal(chosen('Run `make all` now.', 'make'), '`make all`');
  assert.equal(chosen('- `USD/JPY`', 'USD'), '`USD/JPY`');
  assert.equal(chosen('Before.\n\n```\nsome code\n```', 'some code'), NOT_HERE, 'a block of code has no text to comment on');
});

test('labels and attributes are not taken for the text they name', () => {
  // "energy" is in the label and in the sentence: the comment must go on the sentence.
  const labelled = '<!-- eq:energy -->\nThe energy is low.';
  assert.equal(chosen(labelled, 'energy'), 'energy');
  assert.equal(labelled.indexOf('energy is'), labelled.lastIndexOf('energy'));
  assert.equal(chosen('## Mean field {#sec:mean-field .unnumbered}', 'Mean field'), 'Mean field');
  assert.equal(chosen('1. first point\n2. point 2 of 2', '2 of 2'), '2 of 2', 'nor the number of an item for a number in it');
});

test('each part of the page is commented by itself: a cell, an item, a paragraph of a box', () => {
  const table = '| Asset | Volatility |\n|---|---:|\n| bonds | 7.0% |';
  assert.equal(chosen(table, 'bonds'), 'bonds');
  assert.equal(chosen(table, 'Asset\nVolatility'), NOT_ONE_PART);
  assert.equal(chosen('- one item\n\n- another item, after a blank line', 'another item'), 'another item');
  const box = '::: {.theorem title="Main result"}\nThe claim holds.\n\nIts proof is short.\n:::';
  assert.equal(chosen(box, 'claim holds.'), 'claim holds.');
  assert.equal(chosen(box, 'holds.\nIts proof'), NOT_ONE_PART);
  assert.equal(chosen(box, 'Main result'), NOT_HERE, 'the title of a box is made from its attributes: no text of the file is drawn there');
  assert.equal(chosen('---\ntitle: "The Title"\n---\n\nText.', 'The Title'), NOT_HERE, 'so is the title block');
});

test('a selection that touches a comment is answered as it is: what adds the comment says why it cannot', () => {
  const source = 'An {{ old remark [[keep]] }} stays here.';
  assert.equal(chosen(source, 'old'), 'old', 'inside one: that comment is opened');
  assert.equal(chosen(source, 'remark stays'), '{{ old remark [[keep]] }} stays');
  assert.equal(chosen(source, 'stays here'), 'stays here');
});

test('whatever is selected, the comment is drawn on it when the whole document is read again', () => {
  // The answer is found in a block read by itself. This reads the document as the preview will, for every stretch
  // between two words of every block: the marked text must hold the selection, and be what the answer said.
  const sample = fs.readFileSync(new URL('../docs/sample/notes.md', import.meta.url), 'utf8');
  const pandoc = [
    '---', 'title: "A title"', '---', '', '# Start {#sec:start}', '', 'Some *emphasis* and **strong text**, a [link](https://example.org), `code`, and $x^2$.', '',
    '- item one, with $a_i$', '', '- item two', '  1. nested **item**', '', '> A quote, said twice.', '', '\\begin{align*}', 'a &= b', '\\end{align*}', '',
    '::: {.definition title="A thing"}', 'A thing is $T$.', ':::', '', '| a | b |', '|---|---|', '| $c$ | d e |', '', 'Last line, the end.', '',
  ].join('\n');
  let answered = 0;
  for (const text of [sample, pandoc]) {
    const renderer = createMarkdownRenderer({ renderMath: formula });
    for (const block of renderer.render(text, MD)) {
      const drawn = drawnText(block.html).text;
      const edges = [...drawn.matchAll(/[\p{L}\p{N}]+|\uFFFC/gu)].flatMap((word) => [word.index, word.index + word[0].length]);
      for (const a of edges) {
        for (const b of edges.filter((edge) => edge > a).slice(0, 8)) {
          const found = sourceOfSelection({ renderer, text, syntax: MD, block, drawn, a, b });
          const written = text.slice(found.from, found.to);
          if (found.problem || written.includes('{{') || written.includes(']]')) continue;
          answered++;
          const next = text.slice(0, found.from) + formatComment(written, 'note', MD) + text.slice(found.to);
          const line = text.slice(0, found.from).split('\n').length - 1;
          const again = drawnText(createMarkdownRenderer({ renderMath: formula }).render(next, MD).find((item) => item.from <= line && line < item.to).html);
          const marks = [...again.marks.values()].map((mark) => again.text.slice(mark.from, mark.to).replace(/\s/g, ''));
          const said = drawn.slice(found.a, found.b).replace(/\s/g, '');
          assert.ok(marks.includes(said) && said.includes(drawn.slice(a, b).replace(/\s/g, '')), `${JSON.stringify(drawn.slice(a, b))} gave a comment on ${JSON.stringify(written)}, drawn as ${JSON.stringify(marks)}`);
        }
      }
    }
  }
  assert.ok(answered > 1500, `only ${answered} selections were answered`);
});
