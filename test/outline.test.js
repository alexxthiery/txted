import { test } from 'node:test';
import assert from 'node:assert/strict';
import { outline, headingAtLine, paperOutline } from '../src/text/outline.js';
import { MD, TEX } from './helpers.js';

const md = (text) => outline(text, 'md', MD).map((h) => [h.level, h.title, h.line]);
const tex = (text) => outline(text, 'tex', TEX).map((h) => [h.level, h.title, h.line]);

test('markdown: headings are listed with their level and line', () => {
  const source = ['# Title', '', 'text', '', '## First part', 'text', '### Detail ###', '', '## Second part'].join('\n');
  assert.deepEqual(md(source), [[1, 'Title', 0], [2, 'First part', 4], [3, 'Detail', 6], [2, 'Second part', 8]]);
});

test('markdown: underlined headings count too', () => {
  assert.deepEqual(md('Big title\n=========\n\ntext\n\nSmaller\n---\n\ntext'), [[1, 'Big title', 0], [2, 'Smaller', 5]]);
  // A rule or a list under a blank line is not an underline.
  assert.deepEqual(md('text\n\n---\n\nmore'), []);
});

test('markdown: a "#" inside code or display math is not a heading', () => {
  // A Python comment in a code block must not appear in the outline.
  const source = ['# Real', '', '```python', '# not a heading', '```', '', '~~~', '## nor this', '~~~', '', '$$', '# nor this', '$$', '', '    # indented code', '', '## Also real'].join('\n');
  assert.deepEqual(md(source), [[1, 'Real', 0], [2, 'Also real', 16]]);
});

test('markdown: what is not a heading', () => {
  assert.deepEqual(md('#hashtag is text\n\n####### seven is too many\n\n#\n\ntext # not at the start'), []);
});

test('markdown: titles are shown as read, without comment markup or emphasis marks', () => {
  const source = '## {{ Intro [[rename this]] }} to **bold** and `code` <!-- sec:intro -->';
  assert.deepEqual(md(source), [[2, 'Intro to bold and code', 0]]);
});

test('markdown: the attributes Pandoc reads after a title are not part of it', () => {
  // The outline listed "Introduction {.unnumbered}".
  assert.deepEqual(md('## Introduction {.unnumbered}\n\n## Details {#appendix-a}\n\nSetext {-}\n---\n\n## A set {x}'),
    [[2, 'Introduction', 0], [2, 'Details', 2], [2, 'Setext', 4], [2, 'A set {x}', 7]]);
});

test('markdown: the header of settings holds no heading', () => {
  // Its last setting and its closing "---" would read as an underlined title, a "#" in it as a heading.
  const source = ['---', 'title: A study', '# a YAML comment', 'fontsize: 11pt', '---', '', '## Introduction'].join('\n');
  assert.deepEqual(md(source), [[2, 'Introduction', 6]]);
});

test('latex: sectioning commands are listed, with levels in their usual order', () => {
  const source = ['\\documentclass{article}', '\\begin{document}', '\\section{Introduction}', 'text', '\\subsection*{Setting}', '\\subsubsection[short]{A long title}', '\\section{Results}', '\\end{document}'].join('\n');
  assert.deepEqual(tex(source), [[2, 'Introduction', 2], [3, 'Setting', 4], [4, 'A long title', 5], [2, 'Results', 6]]);
  assert.deepEqual(tex('\\part{One}\n\\chapter{Two}\n\\paragraph{Six}'), [[0, 'One', 0], [1, 'Two', 1], [5, 'Six', 2]]);
});

test('latex: braces inside a title, commented-out lines and other commands', () => {
  const source = ['\\section{The $\\mathbb{R}^n$ case \\emph{again}}', '% \\section{Commented out}', 'text \\section{Mid line} more', '\\sectionmark{not one}', '\\section {Spaced}', '\\section{\\cmt{Old title}{rename}}'].join('\n');
  assert.deepEqual(tex(source), [
    [2, 'The $\\mathbb{R}^n$ case \\emph{again}', 0],
    [2, 'Mid line', 2],
    [2, 'Spaced', 4],
    [2, 'Old title', 5],
  ]);
});

test('an empty or heading-less document has an empty outline', () => {
  assert.deepEqual(md(''), []);
  assert.deepEqual(tex('just text'), []);
});

test('headingAtLine finds the section a line belongs to', () => {
  // The outline highlights the section the cursor is in.
  const headings = [{ line: 2 }, { line: 10 }, { line: 11 }, { line: 40 }];
  assert.equal(headingAtLine(headings, 0), -1); // before the first heading
  assert.equal(headingAtLine(headings, 2), 0);
  assert.equal(headingAtLine(headings, 9), 0);
  assert.equal(headingAtLine(headings, 10), 1);
  assert.equal(headingAtLine(headings, 11), 2);
  assert.equal(headingAtLine(headings, 500), 3);
  assert.equal(headingAtLine([], 5), -1);
});

// A paper as the server describes it: per file, headings and the lines that pull in other files.
const PAPER = {
  '/p/main.tex': { headings: [{ level: 2, title: 'Intro', line: 3 }, { level: 2, title: 'End', line: 9 }], includes: [{ path: '/p/a.tex', line: 5 }, { path: '/p/b.tex', line: 6 }, { path: '/p/missing.tex', line: 7 }] },
  '/p/a.tex': { headings: [{ level: 2, title: 'A', line: 0 }, { level: 3, title: 'A tail', line: 8 }], includes: [{ path: '/p/a1.tex', line: 4 }] },
  '/p/a1.tex': { headings: [{ level: 3, title: 'Deep', line: 2 }], includes: [] },
  '/p/b.tex': { headings: [], includes: [{ path: '/p/b1.tex', line: 0 }] },
  '/p/b1.tex': { headings: [{ level: 2, title: 'B', line: 1 }], includes: [] },
};
const structureOf = (path) => PAPER[path];
const titles = (result) => result.entries.map((entry) => entry.title);

test('paperOutline lists the headings of all files in the order the paper reads', () => {
  // A heading after an \input must come after everything that file brings in.
  const result = paperOutline('/p/main.tex', structureOf);
  assert.deepEqual(titles(result), ['Intro', 'A', 'Deep', 'A tail', 'B', 'End']);
  assert.deepEqual(result.entries[2], { path: '/p/a1.tex', level: 3, title: 'Deep', line: 2 });
  assert.equal(result.current, -1);
});

test('paperOutline finds the heading that holds the cursor, across files', () => {
  const at = (path, line) => titles(paperOutline('/p/main.tex', structureOf, { path, line }))[paperOutline('/p/main.tex', structureOf, { path, line }).current];
  assert.equal(at('/p/main.tex', 4), 'Intro');
  assert.equal(at('/p/main.tex', 0), undefined, 'before the first heading of the paper');
  // In main.tex below the \input lines: the last heading read is the one those files ended on.
  assert.equal(at('/p/main.tex', 8), 'B');
  assert.equal(at('/p/main.tex', 20), 'End');
  // In a file whose text starts before its own first heading: the section it was pulled into.
  assert.equal(at('/p/a1.tex', 0), 'A');
  assert.equal(at('/p/a1.tex', 5), 'Deep');
  assert.equal(at('/p/a.tex', 6), 'Deep', 'below the \\input of a1, before "A tail"');
  assert.equal(at('/p/b.tex', 0), 'A tail');
});

test('paperOutline survives a file that pulls itself in, and files it knows nothing about', () => {
  const loop = { '/m.tex': { headings: [{ level: 2, title: 'M', line: 0 }], includes: [{ path: '/n.tex', line: 1 }] }, '/n.tex': { headings: [{ level: 2, title: 'N', line: 0 }], includes: [{ path: '/m.tex', line: 1 }] } };
  assert.deepEqual(titles(paperOutline('/m.tex', (path) => loop[path])), ['M', 'N']);
  assert.deepEqual(paperOutline('/nowhere.tex', () => undefined), { entries: [], current: -1 });
});
