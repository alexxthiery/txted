import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMarkdownRenderer } from '../src/text/mdpreview.js';
import { parseComments } from '../src/text/comments.js';
import { MD } from './helpers.js';

// A stand-in for KaTeX that shows exactly what it was given.
const plainMath = (tex, display) => `<m class="${display ? 'display' : 'inline'}">${tex}</m>`;
const render = (text, options = {}, syntax = MD) => createMarkdownRenderer(options).render(text, syntax);
const htmlOf = (text, options, syntax) => render(text, options, syntax).map((block) => block.html).join('\n');
const linesOf = (blocks) => blocks.map((block) => [block.from, block.to]);

test('each rendered block knows the source lines it came from', () => {
  // Click-to-jump and follow-the-cursor both rest on these ranges.
  const source = [
    '# Title', '', 'First paragraph', 'over two lines.', '', '- item a', '- item b', '',
    '$$', 'x^2', '$$', '', '```js', 'code', '```', '', 'Last.', '',
  ].join('\n');
  const blocks = render(source);
  assert.deepEqual(linesOf(blocks), [[0, 1], [2, 4], [5, 6], [6, 7], [8, 11], [12, 15], [16, 17]]);
  assert.match(blocks[0].html, /<h1[^>]*>Title<\/h1>/);
  assert.match(blocks[2].html, /<ul[^>]*>\s*<li/);
  assert.match(blocks[5].html, /<pre>.*code/s);
});

test('each item of a list is a block of its own', () => {
  // A 3,000-item list drawn as one block froze the page for half a second on
  // every keystroke: the whole list was re-rendered and laid out again.
  const blocks = render('intro\n\n- item a\n- item b\n  continued\n- item c\n\nafter');
  assert.deepEqual(linesOf(blocks), [[0, 1], [2, 3], [3, 5], [5, 6], [7, 8]]);
  assert.deepEqual(blocks.map((b) => Boolean(b.part)), [false, true, true, true, false]);
  assert.match(blocks[1].html, /^<ul>\s*<li data-l="0">item a<\/li>\s*<\/ul>\s*$/);
  assert.match(blocks[2].html, /^<ul>\s*<li data-l="0">item b\s+continued<\/li>\s*<\/ul>\s*$/);
});

test('the first item of each list is marked, so that two lists in a row can be set apart', () => {
  // Items are separate blocks: without the mark, a numbered list followed by a
  // bulleted one is drawn as a single run, with no space where the second begins.
  const blocks = render('1. one\n2. two\n\n- a\n- b\n\ntext\n\n* c');
  assert.deepEqual(blocks.map((b) => [Boolean(b.part), Boolean(b.first)]),
    [[true, true], [true, false], [true, true], [true, false], [false, false], [true, true]]);
  // An item that starts a list and one that continues another must not pass for the same block,
  // or a redraw would keep the wrong mark: "5." is first here, fifth there, with the same text.
  const starts = render('5. same')[0];
  const continues = render('1. a\n2. b\n3. c\n4. d\n5. same')[4];
  assert.equal(starts.html, continues.html);
  assert.notEqual(starts.key, continues.key);
});

test('the address of a picture goes through imageUrl, so that the page can ask for a file beside the document', () => {
  // A relative address would be asked of the txted server itself and the picture would not show.
  const seen = [];
  const imageUrl = (src) => { seen.push(src); return `/shown?${src}`; };
  const renderer = createMarkdownRenderer({ renderMath: plainMath, imageUrl });
  const [block] = renderer.render('![a plot](figures/fit%20one.png "Fit")', MD);
  assert.match(block.html, /<img src="\/shown\?figures\/fit%20one\.png" alt="a plot" title="Fit">/);
  assert.equal(block.html, block.html, 'reading the html again does not translate the address twice');
  assert.deepEqual(seen, ['figures/fit%20one.png']);
  // Links are left alone here: where a click leads is decided when it happens.
  assert.match(renderer.render('[code](plot.py)', MD)[0].html, /<a href="plot\.py">code<\/a>/);
  // Without the option, addresses stay as written.
  assert.match(htmlOf('![x](a.png)', { renderMath: plainMath }), /<img src="a\.png"/);
});

test('an item keeps its number, its nested list and its spacing', () => {
  const numbered = render('3. third\n4. fourth\n\nText.\n\n1. one\n2. two');
  assert.deepEqual(numbered.filter((b) => b.part).map((b) => b.html.match(/<ol[^>]*>/)[0]), ['<ol start="3">', '<ol start="4">', '<ol>', '<ol start="2">']);

  const [nested] = render('- item a\n  - sub one\n  - sub two\n- item b');
  assert.deepEqual([nested.from, nested.to], [0, 3]);
  // The line offsets inside the block let a click land on the sub-item's own line.
  assert.deepEqual([...nested.html.matchAll(/<li data-l="(\d+)"/g)].map((m) => m[1]), ['0', '1', '2']);

  assert.ok(!render('- tight a\n- tight b')[0].html.includes('<p'));
  assert.ok(render('- loose a\n\n- loose b')[0].html.includes('<p'));
});

test('editing one item of a list renders that item only', () => {
  let calls = 0;
  const renderer = createMarkdownRenderer({ renderMath: (tex, display) => { calls++; return plainMath(tex, display); } });
  const items = Array.from({ length: 50 }, (_, i) => `- item ${i} with $x_{${i}}$`);
  renderer.render(items.join('\n'), MD).forEach((b) => b.html);
  assert.equal(calls, 50);
  items[20] = '- item 20 edited with $y$';
  const blocks = renderer.render(items.join('\n'), MD);
  blocks.forEach((b) => b.html);
  assert.equal(calls, 51);
  assert.equal(blocks.length, 50);
  assert.ok(blocks[20].html.includes('<m class="inline">y</m>'));
});

test('math is rendered, inline and display, and is not read as Markdown', () => {
  const html = htmlOf('Let $a_i b_j$ and $c*d*e$ hold.\n\n$$\n\\begin{aligned}\nx &= 1 \\\\\ny &= 2\n\\end{aligned}\n$$\n', { renderMath: plainMath });
  assert.ok(html.includes('<m class="inline">a_i b_j</m>'));
  assert.ok(html.includes('<m class="inline">c*d*e</m>')); // not <em>
  assert.ok(html.includes('<m class="display">\\begin{aligned}\nx &amp;= 1 \\\\\ny &amp;= 2\n\\end{aligned}</m>'.replace(/&amp;/g, '&')));
  assert.ok(!html.includes('<em>'));
});

test('real KaTeX output is produced by default, and bad TeX is shown, not thrown', () => {
  const good = htmlOf('Inline $\\frac{a}{b}$ here.\n\n$$\n\\sum_{i=1}^n i\n$$\n');
  assert.equal((good.match(/class="katex"/g) || []).length, 2);
  assert.ok(good.includes('katex-display'));
  const bad = htmlOf('Broken $\\frac{a$ formula.');
  assert.ok(bad.includes('katex-error'));
  assert.ok(bad.includes('\\frac{a'));
});

test('dollar signs that are not math stay text', () => {
  const html = htmlOf('It costs $5 and $6 today, or \\$7 with $x$ extra. Code `$y$` too.', { renderMath: plainMath });
  assert.deepEqual([...html.matchAll(/<m class="inline">(.*?)<\/m>/g)].map((m) => m[1]), ['x']);
  assert.ok(html.includes('$5 and $6'));
  assert.ok(html.includes('<code>$y$</code>'));
});

test('display math may follow a line of text directly, and unclosed $$ is plain text', () => {
  const blocks = render('Consider\n$$\nx^2\n$$\nafter.\n\n$$ never closed', { renderMath: plainMath });
  assert.ok(blocks.some((b) => b.html.includes('<m class="display">x^2</m>')));
  assert.ok(blocks.at(-1).html.includes('$$ never closed'));
});

test('raw HTML and script links in a document are shown as text, never run', () => {
  // The page holds the cookie that lets it write files: a document must not be able to script it.
  const html = htmlOf('Hello <script>alert(1)</script> and <img src=x onerror=alert(1)>.\n\n<div onclick="x()">block</div>\n\n[click](javascript:alert(1))');
  assert.ok(!/<script|<img|<div|href="javascript:/i.test(html), html);
  assert.ok(html.includes('&lt;script&gt;'));
});

test('HTML comments used as labels are hidden and do not shift what follows', () => {
  // The user's Markdown keeps LaTeX labels in comments: <!-- eq:loss --> before a formula.
  const source = ['<!-- sec:intro -->', '## Intro', '', '<!-- eq:loss -->', '$$', 'x', '$$', '', 'Text <!-- aside --> continues.'].join('\n');
  const blocks = render(source, { renderMath: plainMath });
  const html = blocks.map((b) => b.html).join('\n');
  assert.ok(!/sec:intro|eq:loss|aside|&lt;!--/.test(html), html);
  assert.deepEqual(linesOf(blocks), [[1, 2], [4, 7], [8, 9]]);
  assert.match(blocks[0].html, /<h2[^>]*>Intro<\/h2>/);
  assert.ok(blocks[1].html.includes('<m class="display">x</m>'));
  assert.match(blocks[2].html, /Text\s+continues\./);
});

test('a comment is shown as highlighted text with its note; the delimiters are not shown', () => {
  const html = htmlOf('The estimator is {{ asymptotically unbiased [[needs a "proof" <b>]] }} under H0.');
  assert.ok(html.includes('<mark class="pv-cmt" data-cmt="0">asymptotically unbiased</mark>'), html);
  assert.ok(html.includes('<span class="pv-note" data-cmt="0">needs a &quot;proof&quot; &lt;b&gt;</span>'), html);
  assert.ok(!/\{\{|\[\[|\]\]|\}\}/.test(html), html);
  assert.match(html, /The estimator is <mark.*<\/span> under H0\./);
});

test('Markdown inside the commented text is still rendered', () => {
  const html = htmlOf('{{ a **bold** claim with $x$ [[check]] }}', { renderMath: plainMath });
  assert.match(html, /<mark class="pv-cmt" data-cmt="0">a <strong>bold<\/strong> claim with <m class="inline">x<\/m><\/mark>/);
});

test('comment numbers match the editor\'s own list, across blocks', () => {
  // A click on note k opens comment k of the document.
  const source = 'One {{ a [[first]] }}.\n\n- item {{ b [[second]] }}\n\nLast {{ c [[third]] }} and {{ d [[fourth]] }}.';
  const html = htmlOf(source);
  const shown = [...html.matchAll(/<span class="pv-note" data-cmt="(\d+)">(.*?)<\/span>/g)].map((m) => [Number(m[1]), m[2]]);
  assert.deepEqual(shown, parseComments(source, MD).map((c, i) => [i, c.body]));
  assert.equal(shown.length, 4);
});

test('a comment inside a formula highlights the formula and leaves the TeX clean', () => {
  // The markers must never reach KaTeX, or the formula would render as an error.
  const seen = [];
  const html = htmlOf('We have $x = {{ \\frac{a}{b} [[sign?]] }} + 1$ here.', { renderMath: (tex, display) => { seen.push(tex); return plainMath(tex, display); } });
  assert.deepEqual(seen, ['x = \\frac{a}{b} + 1']);
  assert.match(html, /<mark class="pv-cmt" data-cmt="0"><m class="inline">x = \\frac\{a\}\{b\} \+ 1<\/m><\/mark><span class="pv-note" data-cmt="0">sign\?<\/span>/);
});

test('a comment on a whole environment leaves it a formula', () => {
  // "{{ \begin{align} ... \end{align} [[note]] }}" was drawn as a paragraph of TeX source: the marker of the comment stood before \begin.
  const seen = [];
  const renderMath = (tex, display) => { seen.push([tex, display]); return plainMath(tex, display); };
  const html = htmlOf('Text.\n\n{{ \\begin{align}\na &= b \\\\\nc &= d\n\\end{align} [[check]] }}\n\nAfter.', { renderMath });
  assert.deepEqual(seen, [['\\begin{align*}\na &= b \\\\\nc &= d\n\\end{align*}', true]], 'one displayed formula, without a number, and no marker in its TeX');
  assert.match(html, /<div class="pv-math"><mark class="pv-cmt" data-cmt="0"><m class="display">[^<]*<\/m><\/mark><span class="pv-note" data-cmt="0">check<\/span><\/div>/);
  // The comment written on lines of its own, and one that takes the text before the formula with it.
  seen.length = 0;
  htmlOf('{{\n\\begin{equation}\nx = 1\n\\end{equation}\n[[check]] }}\n\n{{ So\n\\begin{gather*}\ny\n\\end{gather*} [[why]] }}', { renderMath });
  assert.deepEqual(seen, [['\\begin{equation*}\nx = 1\n\\end{equation*}', true], ['\\begin{gather*}\ny\n\\end{gather*}', true]]);
  // Written by hand, with more spaces or none (both are the same comment).
  seen.length = 0;
  htmlOf('{{   \\begin{align*}\nz\n\\end{align*}   [[a]] }}\n\n{{\\begin{align*}\nw\n\\end{align*}[[b]]}}', { renderMath });
  assert.deepEqual(seen, [['\\begin{align*}\nz\n\\end{align*}', true], ['\\begin{align*}\nw\n\\end{align*}', true]]);
  // Delimiters set without the spaces: the space written after the opening one is then part of the text.
  seen.length = 0;
  htmlOf('<< \\begin{align*}\nv\n\\end{align*} || c >>', { renderMath }, { open: '<<', mid: '||', close: '>>', balanced: false });
  assert.deepEqual(seen, [['\\begin{align*}\nv\n\\end{align*}', true]]);
});

test('a comment on a whole "$$" formula leaves it a displayed formula', () => {
  // The marker of the comment stood before "$$", so the lines were read as a paragraph: with "=" on a line of
  // its own, as in a formula written one term per line, the paragraph became a heading that showed "E".
  const seen = [];
  const renderMath = (tex, display) => { seen.push([tex, display]); return plainMath(tex, display); };
  const html = htmlOf('Text.\n\n{{ $$\nE\n=\nmc^2\n$$ [[derive]] }}\n\nAfter.', { renderMath });
  assert.deepEqual(seen, [['E\n=\nmc^2', true]]);
  assert.match(html, /<div class="pv-math"><mark class="pv-cmt" data-cmt="0"><m class="display">[^<]*<\/m><\/mark><span class="pv-note" data-cmt="0">derive<\/span><\/div>/);
  assert.doesNotMatch(html, /<h1/);
  // On one line, and with the comment on a part of it: the whole formula is marked, its TeX left clean.
  seen.length = 0;
  const others = htmlOf('{{ $$ a = b $$ [[one]] }}\n\n$$\nc = {{ d [[two]] }}\n$$', { renderMath });
  assert.deepEqual(seen, [['a = b', true], ['c = d', true]]);
  assert.equal(others.match(/<div class="pv-math"><mark class="pv-cmt"/g).length, 2);
});

test('a block can be drawn by itself with marks at places of its source', () => {
  // What a comment on a selection of the preview rests on (mdselect.js): where each place of the source is in the drawing.
  const renderer = createMarkdownRenderer({ renderMath: plainMath });
  renderer.render('See [the docs][d].\n\n[d]: https://example.org/docs', MD);
  const source = 'See [the docs][d], **now** $x$.';
  const html = renderer.drawnAlone(source, MD, [0, 3, source.indexOf('docs'), source.indexOf('now'), source.indexOf('$x'), source.indexOf('x$'), source.length]);
  assert.equal(html, '<p><i data-at="0"></i>See<i data-at="1"></i> <a href="https://example.org/docs">the <i data-at="2"></i>docs</a>, <strong><i data-at="3"></i>now</strong> <i data-at="4"></i><m class="inline">x</m>.<i data-at="6"></i></p>\n',
    'the link is known from the document rendered last; the place inside the formula (5) is in no drawn text');
  assert.equal(renderer.drawnAlone('A {{ word [[note]] }} here.', MD, [4, 5, 12]), '<p>A <mark class="pv-cmt" data-cmt="0"><i data-at="1"></i>word</mark><span class="pv-note" data-cmt="0">note</span> here.</p>\n',
    'places in the delimiters and the note of a comment are left out');
  // Around a displayed formula, places stay where they are; no place makes it something else.
  assert.equal(renderer.drawnAlone('$$\nE\n=\nm\n$$', MD, [0, 2, 9, 11]), '<div class="pv-math"><i data-at="0"></i><m class="display">E\n=\nm</m><i data-at="3"></i></div>\n');
  assert.equal(renderer.drawnAlone('\\begin{align}\na\n\\end{align}', MD, [0, 13, 27]), '<div class="pv-math"><i data-at="0"></i><m class="display">\\begin{align*}\na\n\\end{align*}</m><i data-at="2"></i></div>\n');
});

test('a comment inside an attribute does not break the HTML', () => {
  const html = htmlOf('![{{ a figure [[bigger]] }}](pic.png) and [{{ link [[where?]] }}](http://x.org)');
  assert.ok(!/<img[^>]*<mark/.test(html), html);
  assert.match(html, /<img[^>]*alt="a figure"/);
  assert.match(html, /<a href="http:\/\/x\.org"><mark class="pv-cmt" data-cmt="1">link<\/mark>/);
});

test('a comment that spans lines does not shift the line numbers after it', () => {
  // Its note is taken out of the flow; the blocks below must still point at their own lines.
  const source = 'A {{ text [[line one\nline two\n\nline four]] }} end.\n\nNext paragraph.';
  const blocks = render(source);
  assert.deepEqual(linesOf(blocks), [[0, 4], [5, 6]]);
  assert.match(blocks[0].html, /^<p[^>]*>A <mark[^>]*>text<\/mark><span[^>]*>line one line two line four<\/span>\s+end\.<\/p>\s*$/);
});

test('the configured delimiters are used, and an unfinished comment is plain text', () => {
  const custom = { open: '<<', mid: '||', close: '>>', balanced: false };
  assert.ok(htmlOf('see <<this||reword>> now', {}, custom).includes('<mark class="pv-cmt" data-cmt="0">this</mark>'));
  const unfinished = htmlOf('see {{ this [[never closed');
  assert.ok(unfinished.includes('{{ this [[never closed') && !unfinished.includes('<mark'));
});

test('html is produced only for the blocks that are asked for', () => {
  // A long document is not drawn in full: only the blocks near the reader are.
  // Rendering everything up front froze the page for seconds on a 1 MB file.
  let calls = 0;
  const renderer = createMarkdownRenderer({ renderMath: (tex, display) => { calls++; return plainMath(tex, display); } });
  const blocks = renderer.render('Para one $a$.\n\nPara two $b$ and $c$.\n\n<!-- label -->\n\nPara three $d$.', MD);
  assert.equal(calls, 0);
  assert.deepEqual(linesOf(blocks), [[0, 1], [2, 3], [6, 7]]); // ranges, and the hidden label, are known without rendering
  assert.ok(blocks[1].html.includes('<m class="inline">b</m>'));
  assert.equal(calls, 2);
  assert.equal(blocks[1].html, blocks[1].html);
  assert.equal(calls, 2); // asked twice, rendered once
});

test('a block renders the same wherever it sits, and unchanged blocks are not rendered again', () => {
  // This is what makes typing in a long document cheap: one block is redrawn, not all.
  let calls = 0;
  const renderer = createMarkdownRenderer({ renderMath: (tex, display) => { calls++; return plainMath(tex, display); } });
  const show = (blocks) => blocks.map((b) => [b.key, b.html]);
  const first = show(renderer.render('Para one $a$.\n\nPara two $b$.\n\nPara three $c$.', MD));
  assert.equal(calls, 3);

  const moved = renderer.render('New first.\n\nPara one $a$.\n\nPara two $b$.\n\nPara three $c$.', MD);
  assert.deepEqual(show(moved).slice(1), first);
  assert.equal(calls, 3); // nothing re-rendered
  assert.deepEqual(linesOf(moved), [[0, 1], [2, 3], [4, 5], [6, 7]]);

  const edited = renderer.render('New first.\n\nPara one $a$.\n\nPara two $d$.\n\nPara three $c$.', MD);
  assert.deepEqual(edited.map((b, i) => b.key === moved[i].key), [true, true, false, true]);
  assert.ok(edited[2].html.includes('<m class="inline">d</m>'));
  show(edited);
  assert.equal(calls, 4); // only the edited paragraph
});

test('html already produced is kept across renders, html never asked for is not produced later by itself', () => {
  let calls = 0;
  const renderer = createMarkdownRenderer({ renderMath: (tex, display) => { calls++; return plainMath(tex, display); } });
  const source = 'Seen $a$.\n\nNever looked at $b$.';
  void renderer.render(source, MD)[0].html;
  assert.equal(calls, 1);
  const again = renderer.render(source + '\n\nNew.', MD);
  void again[0].html;
  assert.equal(calls, 1); // came from the previous render
  void again[1].html;
  assert.equal(calls, 2);
});

test('identical blocks share a key; different blocks never do', () => {
  const blocks = render('Same.\n\nSame.\n\nOther.');
  assert.equal(blocks[0].key, blocks[1].key);
  assert.notEqual(blocks[0].key, blocks[2].key);
});

test('a link defined elsewhere is updated when its definition changes', () => {
  // The one case where a block depends on another: reference links.
  const renderer = createMarkdownRenderer();
  const before = renderer.render('See [the paper][p].\n\n[p]: http://old.example', MD);
  assert.ok(before[0].html.includes('href="http://old.example"'));
  const after = renderer.render('See [the paper][p].\n\n[p]: http://new.example', MD);
  assert.ok(after[0].html.includes('href="http://new.example"'), after[0].html);
});

test('the syntax line of a file is not shown, and its example is not a comment', () => {
  // Counted as a comment, it would shift every note: a click on the second would open the first.
  const angle = { open: '<<', mid: ' || ', close: '>>', balanced: false };
  const blocks = render('<!-- txted comments: <<TEXT || COMMENT>> -->\n# Title\n\nA <<word || note>> here.', {}, angle);
  const html = blocks.map((block) => block.html).join('\n');
  assert.ok(!html.includes('txted comments') && !html.includes('TEXT'), html);
  assert.match(html, /<mark class="pv-cmt" data-cmt="0">word<\/mark><span class="pv-note" data-cmt="0">note<\/span>/);
  assert.deepEqual(linesOf(blocks), [[1, 2], [3, 4]], 'the lines below keep their numbers');
});

test('an empty document renders to no blocks', () => {
  assert.deepEqual(render(''), []);
  assert.deepEqual(render('\n\n  \n'), []);
});
