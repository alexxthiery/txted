import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMarkdownRenderer } from '../src/text/mdpreview.js';
import { parseAttributes, trailingAttributes } from '../src/text/mdattrs.js';
import { frontMatter } from '../src/text/frontmatter.js';
import { MD } from './helpers.js';

// A paper written for Pandoc is Markdown with a header of settings, TeX environments
// and boxes. Drawn as plain Markdown, each of these was a stretch of raw source.

// A stand-in for KaTeX that shows exactly what it was given.
const plainMath = (tex, display) => `<m class="${display ? 'display' : 'inline'}">${tex}</m>`;
const render = (text, options = { renderMath: plainMath }) => createMarkdownRenderer(options).render(text, MD);
const htmlOf = (text, options) => render(text, options).map((block) => block.html).join('\n');
const linesOf = (blocks) => blocks.map((block) => [block.from, block.to]);
const textOf = (html) => html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();

test('an attribute list is read into its identifier, classes and values', () => {
  assert.deepEqual(parseAttributes('.definition #def:heritability title="Heritability of a trait"'),
    { id: 'def:heritability', classes: ['definition'], values: { title: 'Heritability of a trait' } });
  assert.deepEqual(parseAttributes(" #a .b .c width=50% lang='en' "), { id: 'a', classes: ['b', 'c'], values: { width: '50%', lang: 'en' } });
  assert.deepEqual(parseAttributes('-'), { id: null, classes: ['unnumbered'], values: {} });
  // Braces that hold anything else are text of the document, not attributes.
  for (const text of ['', '  ', 'x', 'a b', '.a, .b', 'x^2', '#', '.']) assert.equal(parseAttributes(text), null, text);
});

test('attributes are taken from the end of a title, and only when they are attributes', () => {
  assert.deepEqual(trailingAttributes('Results {#sec:results .unnumbered}'), { text: 'Results', attributes: { id: 'sec:results', classes: ['unnumbered'], values: {} } });
  assert.deepEqual(trailingAttributes('The set {x}'), { text: 'The set {x}', attributes: null });
  assert.deepEqual(trailingAttributes('Plain title'), { text: 'Plain title', attributes: null });
});

test('the header of settings is found only at the very top, and only when it is closed', () => {
  const found = frontMatter(['---', 'title: "A study"', 'fontsize: 11pt', '---', '', 'Text.']);
  assert.equal(found.end, 4);
  assert.deepEqual(found.fields.title, { line: 1, lines: ['A study'] });
  assert.equal(frontMatter(['---', 'title: closed by dots', '...', 'Text.']).end, 3);
  assert.equal(frontMatter(['', '---', 'title: x', '---']), null);
  assert.equal(frontMatter(['---', 'title: never closed', '', 'Text.']), null);
  assert.equal(frontMatter(['Text.', '', '---', '', 'More.']), null);
  // A document that starts with a rule and has another one below: the text between them must not vanish.
  assert.equal(frontMatter(['---', '', 'Text between two rules.', '', '---']), null);
  assert.equal(frontMatter(['---', 'Text between two rules.', '---']), null);
  assert.equal(frontMatter(['---', '---', 'Text.']).end, 2);
  assert.equal(frontMatter(['---', '# a comment first', 'title: x', '---']).fields.title.lines[0], 'x');
});

test('title, subtitle, author and date are read in the forms people write them in', () => {
  const { fields } = frontMatter([
    '---',
    "title: 'It''s \"here\"'",
    'subtitle: Plain words: with a colon',
    'author:',
    '  - Ada Lovelace',
    '  - name: Emmy Noether',
    '    affiliation: Göttingen',
    'date: |',
    '  | A note for readers,',
    '  | on two lines.',
    '  |',
    '  | December 2026',
    'abstract: >',
    '  Folded text that is',
    '  one paragraph.',
    'header-includes:',
    '  - \\usepackage{amsmath}',
    '---',
  ]);
  assert.deepEqual(fields.title.lines, ['It\'s "here"']);
  assert.deepEqual(fields.subtitle.lines, ['Plain words: with a colon']);
  assert.deepEqual(fields.author, { line: 3, lines: ['Ada Lovelace', 'Emmy Noether'] });
  assert.deepEqual(fields.date, { line: 7, lines: ['A note for readers,', 'on two lines.', '', 'December 2026'] });
  assert.deepEqual(Object.keys(fields).sort(), ['author', 'date', 'subtitle', 'title']);
  assert.deepEqual(frontMatter(['---', 'author: [Ada Lovelace, "Noether, Emmy"]', 'date: >', '  Folded', '  date', '---']).fields,
    { author: { line: 1, lines: ['Ada Lovelace', 'Noether, Emmy'] }, date: { line: 2, lines: ['Folded date'] } });
});

test('the header of settings is drawn as a title block, and its other settings are not shown', () => {
  // It was drawn as text: a rule, then a paragraph of "fontsize: 11pt linestretch: 1.1 ...", then a list of \usepackage lines.
  const source = ['---', 'title: "Twin studies and $h^2$"', 'subtitle: A *critical* introduction', 'author: A. Writer', 'date: December 2026',
    'fontsize: 11pt', 'header-includes:', '  - \\usepackage{amsmath}', '---', '', '## Introduction', '', 'Text.'].join('\n');
  const blocks = render(source);
  assert.deepEqual(linesOf(blocks), [[0, 9], [10, 11], [12, 13]]);
  const [title] = blocks;
  assert.match(title.html, /^<header class="pv-title">/);
  assert.match(title.html, /<h1 data-l="1">Twin studies and <m class="inline">h\^2<\/m><\/h1>/);
  assert.match(title.html, /<p class="pv-subtitle" data-l="2">A <em>critical<\/em> introduction<\/p>/);
  assert.match(title.html, /<p class="pv-author" data-l="3">A\. Writer<\/p>/);
  assert.match(title.html, /<p class="pv-date" data-l="4">December 2026<\/p>/);
  assert.ok(!/fontsize|usepackage|11pt|---/.test(blocks.map((b) => b.html).join('')));
  // The lines below keep their numbers: a click on "Introduction" must lead to line 10.
  assert.match(blocks[1].html, /<h2[^>]*>Introduction<\/h2>/);
});

test('a header without a title shows nothing, and text in it cannot run in the page', () => {
  assert.deepEqual(linesOf(render('---\nstatus: draft\norder: 2\n---\n\nText.')), [[5, 6]]);
  const html = htmlOf('---\ntitle: "<img src=x onerror=alert(1)>"\nauthor: <script>x</script>\n---\n');
  assert.ok(!/<img|<script/.test(html), html);
  assert.ok(html.includes('&lt;img'));
});

test('a comment on the title is shown on the title', () => {
  const html = htmlOf('---\ntitle: A {{ bold [[too strong?]] }} claim\n---\n');
  assert.match(html, /<h1 data-l="1">A <mark class="pv-cmt" data-cmt="0">bold<\/mark><span class="pv-note" data-cmt="0">too strong\?<\/span> claim<\/h1>/);
});

test('a TeX environment written without $$ is display math', () => {
  // As Pandoc reads it. It was drawn as a paragraph of TeX source, with "_" and "*" taken for emphasis.
  const source = ['In a simple model, write', '\\begin{align*}', 'Y&=\\mu+G_*+W,', '\\end{align*}', 'where $G_*$ is inherited.', '',
    '\\begin{equation*}', '\\begin{aligned}', 'a&=b,\\\\', 'c&=d.', '\\end{aligned}', '\\end{equation*}'].join('\n');
  const blocks = render(source);
  assert.deepEqual(linesOf(blocks), [[0, 1], [1, 4], [4, 5], [6, 12]]);
  assert.equal(blocks[1].html, '<div class="pv-math"><m class="display">\\begin{align*}\nY&=\\mu+G_*+W,\n\\end{align*}</m></div>\n');
  assert.match(blocks[2].html, /^<p[^>]*>where <m class="inline">G_\*<\/m> is inherited\.<\/p>/);
  assert.ok(blocks[3].html.includes('\\begin{equation*}\n\\begin{aligned}\na&=b,\\\\\nc&=d.\n\\end{aligned}\n\\end{equation*}'));
  assert.ok(!/<em>/.test(blocks.map((b) => b.html).join('')));
});

test('a numbered environment is drawn without a number, and its label is not shown', () => {
  // Each formula is typeset alone: every one would be numbered (1). KaTeX does not know \label.
  const html = htmlOf('\\begin{equation}\\label{eq:model}\nx=1\n\\end{equation}\n\n\\begin{alignat}{2}\nx&=1&\\quad y&=2 \\label{eq:b}\n\\end{alignat}');
  assert.ok(html.includes('<m class="display">\\begin{equation*}\nx=1\n\\end{equation*}</m>'), html);
  assert.ok(html.includes('<m class="display">\\begin{alignat*}{2}\nx&=1&\\quad y&=2 \n\\end{alignat*}</m>'), html);
});

test('the environments are typeset by KaTeX without an error', () => {
  const html = htmlOf('\\begin{align}\nY&=\\mu+G_*+W,\\label{a}\\\\\nZ&=1\n\\end{align}\n\n\\begin{gather*}\nx=1\\\\ y=2\n\\end{gather*}', {});
  assert.equal((html.match(/katex-display/g) || []).length, 2);
  assert.ok(!html.includes('katex-error'), html);
  assert.ok(!/class="tag"/.test(html), 'no equation number');
});

test('an environment that is not display math, or is not closed before a blank line, stays text', () => {
  // A \begin{align*} being typed must not swallow the text down to the next formula.
  const blocks = render('\\begin{itemize}\n\\item one\n\\end{itemize}\n\n\\begin{align*}\nnever closed\n\nNext.\n\n\\begin{align*}\ny\n\\end{align*}\n\n    \\begin{align*} x \\end{align*}');
  assert.deepEqual(blocks.map((b) => b.html.includes('<m ')), [false, false, false, true, false], blocks.map((b) => b.html).join(''));
  assert.ok(blocks[3].html.includes('<m class="display">\\begin{align*}\ny\n\\end{align*}</m>'));
  assert.match(blocks.at(-1).html, /<pre><code>\\begin\{align\*\} x \\end\{align\*\}/);
  // One line holds a whole environment.
  assert.ok(htmlOf('\\begin{equation*} x=1 \\end{equation*}').includes('<m class="display">\\begin{equation*} x=1 \\end{equation*}</m>'));
});

test('a fenced div with a title is a box: its title, then its content as Markdown', () => {
  const source = ['::: {.keypoint title="In brief, $h^2$"}', 'A **preview** of the conclusion.', '', '- one', '- two', ':::', '', 'After.'].join('\n');
  const blocks = render(source);
  assert.deepEqual(linesOf(blocks), [[0, 6], [7, 8]]);
  const [box] = blocks;
  assert.match(box.html, /^<div class="pv-box pv-box-keypoint" data-l="0">\s*<p class="pv-box-title">In brief, <m class="inline">h\^2<\/m><\/p>/);
  assert.match(box.html, /<p data-l="1">A <strong>preview<\/strong> of the conclusion\.<\/p>/);
  assert.match(box.html, /<li data-l="3">one<\/li>/);
  assert.ok(!box.html.includes(':::') && !box.html.includes('keypoint title'), box.html);
});

test('a definition, an example or a theorem names itself in the title of its box', () => {
  const html = htmlOf('::: {.definition #def:h title="Heritability"}\nWrite $V_A$.\n\\begin{align*}\nh^2=1\n\\end{align*}\n:::\n\n::: proof\nClear.\n:::\n\n:::: {.theorem} ::::\nIt holds.\n::::');
  assert.deepEqual([...html.matchAll(/<p class="pv-box-title">(.*?)<\/p>/g)].map((m) => m[1]), ['Definition (Heritability)', 'Proof', 'Theorem']);
  assert.ok(html.includes('<m class="display">\\begin{align*}\nh^2=1\n\\end{align*}</m>'), 'the formula inside the box is typeset');
});

test('a div without a title is its content, and one inside another is closed by its own fence', () => {
  const plain = htmlOf('::: {.columns}\nLeft and right.\n:::');
  assert.match(plain, /^<div data-l="0">\s*<p data-l="1">Left and right\.<\/p>\s*<\/div>\s*$/);
  const nested = render('::: {.example title="Outer"}\nBefore.\n\n::: {.remark}\nInner.\n:::\n\nStill outer.\n:::\n\nOutside.');
  assert.deepEqual(linesOf(nested), [[0, 9], [10, 11]]);
  assert.match(nested[0].html, /Before\.[\s\S]*<div class="pv-box pv-box-remark"[^>]*>\s*<p class="pv-box-title">Remark<\/p>\s*<p[^>]*>Inner\.<\/p>\s*<\/div>\s*<p[^>]*>Still outer\.<\/p>\s*<\/div>\s*$/);
});

test('a div that is never closed, and colons that open nothing, stay text', () => {
  assert.ok(htmlOf('::: {.keypoint title="Open"}\nText without an end.').includes(':::'));
  assert.ok(htmlOf(':::\n\nText.').includes(':::'));
  assert.ok(htmlOf('::: two words\nText.\n:::').includes('::: two words'));
});

test('what a document puts in the class of a div cannot leave the class', () => {
  // The page holds the cookie that lets it write files: a class must not be able to add an attribute to the box.
  const html = htmlOf('::: {.ok .läuft .a:b title="T" onclick="x()"}\nText.\n:::');
  assert.match(html, /^<div class="pv-box pv-box-ok" data-l="0">/);
  assert.ok(!html.includes('onclick'), html);
});

test('the attributes of a heading are not part of its title', () => {
  const html = htmlOf('## Introduction: an idea {.unnumbered}\n\n## Details {#appendix-a}\n\n## A set {x}\n\nTitle {-}\n=====');
  assert.deepEqual([...html.matchAll(/<h[12][^>]*>(.*?)<\/h[12]>/g)].map((m) => m[1]), ['Introduction: an idea', 'Details', 'A set {x}', 'Title']);
});

test('a span with attributes shows its text only, and an empty one nothing', () => {
  const html = htmlOf('1. []{#ref-1} Lewontin, R. C. (1974). **The analysis.**\n\nA [small *caps*]{.smallcaps} word, a [link](x.md) and [brackets] {.not attributes}.');
  assert.equal(textOf(html), 'Lewontin, R. C. (1974). The analysis. A small caps word, a link and [brackets] {.not attributes}.');
  assert.match(html, /<span>small <em>caps<\/em><\/span>/);
  assert.match(html, /<a href="x\.md">link<\/a>/);
});

test('the place an identifier names is known, so that a link to it can be followed', () => {
  // Citations written [1](#ref-1) led nowhere.
  const renderer = createMarkdownRenderer({ renderMath: plainMath });
  const source = ['Intro [[1](#ref-1)].', '', '## Appendix {#appendix-a}', '', '::: {.definition #def:h}', 'Text.', ':::', '',
    '1. []{#ref-1} First.', '2. []{#ref-2} Second,', '   on two lines.', '', 'Twice []{#ref-1}.'].join('\n');
  renderer.render(source, MD);
  assert.equal(renderer.lineOf('appendix-a'), 2);
  assert.equal(renderer.lineOf('def:h'), 4);
  assert.equal(renderer.lineOf('ref-1'), 8, 'the first place that carries a name is the one');
  assert.equal(renderer.lineOf('ref-2'), 9);
  assert.equal(renderer.lineOf('nowhere'), null);
  renderer.render('Other text.', MD);
  assert.equal(renderer.lineOf('ref-1'), null, 'the places are those of the text drawn last');
});

test('two and three hyphens are the dashes Pandoc makes of them, in text only', () => {
  const html = htmlOf('Pages 400--411, an aside---here---and a rule of four ---- hyphens.\n\nNot in `a--b`, nor in $a--b$, nor in [x--y](http://e.org/a--b).\n\n```\nc--d\n```');
  assert.ok(html.includes('Pages 400\u2013411, an aside\u2014here\u2014and a rule of four ---- hyphens.'), html);
  assert.ok(html.includes('<code>a--b</code>') && html.includes('<m class="inline">a--b</m>') && html.includes('href="http://e.org/a--b"') && html.includes('c--d'), html);
  assert.ok(html.includes('>x\u2013y</a>'));
});

test('a line that is a TeX command alone is not shown, as Pandoc does outside LaTeX', () => {
  const blocks = render('Before.\n\n\\appendix\n\n\\newpage\n\\vspace{1em}\n\nUse \\appendix here.\n\n\\textbf{bold} and more.');
  assert.deepEqual(linesOf(blocks), [[0, 1], [7, 8], [9, 10]]);
  assert.ok(blocks[1].html.includes('Use \\appendix here.'));
});

test('the caption written above a table is marked, so that it is centred with its table', () => {
  // "**Table 1.** ..." is how a caption is written here; it stayed flush left above a centred table.
  const renderer = createMarkdownRenderer({ renderMath: plainMath });
  const caption = '**Table 1.** Mean-field values of $\\beta$.';
  const table = '| Quantity | Value |\n| --- | --- |\n| a | 1 |';
  const withTable = renderer.render(`<!-- tab:values -->\n${caption}\n\n${table}\n\nText.`, MD);
  assert.deepEqual(linesOf(withTable), [[0, 2], [3, 6], [7, 8]]);
  assert.match(withTable[0].html, /^<p class="pv-caption" data-l="0">\s*<strong>Table 1\.<\/strong> Mean-field values of <m class="inline">\\beta<\/m>\.<\/p>/);
  // The same words are no caption when no table follows, and a redraw must not keep the old drawing of them.
  const alone = renderer.render(`<!-- tab:values -->\n${caption}\n\nText.\n\n${table}`, MD);
  assert.ok(!alone[0].html.includes('pv-caption'), alone[0].html);
  assert.notEqual(alone[0].key, withTable[0].key);
  // Nor is any other paragraph above a table, or a list item.
  assert.ok(!htmlOf(`The values are in this table.\n\n${table}`).includes('pv-caption'));
  assert.ok(!htmlOf(`- **Table 1.** in a list\n\n${table}`).includes('pv-caption'));
  assert.ok(htmlOf(`{{ **Table 2:** [[renumber]] }} Other values.\n\n${table}`).includes('<p class="pv-caption"'));
});
