import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLog, changedSources } from '../src/text/texlog.js';
import { parseViewLines, typesetLines, parseEdit } from '../src/text/synctex.js';

// The place of a source line: the first typeset line it is on.
const parseView = (output) => parseViewLines(output)[0] ?? null;

// Taken from a real pdflatex log (-file-line-error), shortened.
const LOG = `This is pdfTeX, Version 3.141592653
(./main.tex
LaTeX Warning: Reference \`eq:1' on page 1 undefined on input line 5.

Overfull \\hbox (12.0pt too wide) in paragraph at lines 9--10
(./sections/two.tex
./sections/two.tex:4: Undefined control sequence.
l.4 Third para \\undefinedmacro
                                here.
The control sequence at the end of the top line
of your error message was never \\def'ed.

)
./main.tex:7: File ended while scanning use of \\frac .
<inserted text>
                \\par
l.7 \\input{sections/two}

./main.tex:8: Missing $ inserted.
<inserted text>
                $
l.8 \\end{document}

./main.tex:8: Missing $ inserted.
<inserted text>
                $
l.8 \\end{document}

./main.tex:8:  ==> Fatal error occurred, no output PDF file produced!
`;

test('parseLog returns each error with its file, line, message and the text TeX had read', () => {
  assert.deepEqual(parseLog(LOG), [
    { file: './sections/two.tex', line: 4, message: 'Undefined control sequence.', context: 'Third para \\undefinedmacro' },
    { file: './main.tex', line: 7, message: 'File ended while scanning use of \\frac .', context: '\\input{sections/two}' },
    { file: './main.tex', line: 8, message: 'Missing $ inserted.', context: '\\end{document}' },
  ]);
});

test('parseLog reports nothing for a clean log, warnings included', () => {
  // Warnings are not failures: listing them as errors would cry wolf on every build.
  assert.deepEqual(parseLog(LOG.split('(./sections/two.tex')[0]), []);
  assert.deepEqual(parseLog(''), []);
});

test('parseLog keeps a path that contains spaces and a colon-free Windows-like name apart from the message', () => {
  const errors = parseLog('./my papers/draft v2.tex:12: LaTeX Error: File `foo.sty\' not found.\n\nl.12 \\usepackage{foo}\n');
  assert.deepEqual(errors, [{ file: './my papers/draft v2.tex', line: 12, message: 'LaTeX Error: File `foo.sty\' not found.', context: '\\usepackage{foo}' }]);
});

test('parseView gives the place in the PDF as a box measured from the top left of the page', () => {
  // Real output of "synctex view". v is the baseline: the box starts H above it.
  const output = `This is SyncTeX command line utility, version 1.5
SyncTeX result begin
Output:/tmp/out/main.pdf
Page:2
x:157.014542
y:156.585541
h:133.768356
v:156.585541
W:343.711060
H:6.918498
before:
offset:0
middle:
after:
Output:/tmp/out/main.pdf
Page:3
x:10.0
y:20.0
h:10.0
v:20.0
W:100.0
H:5.0
SyncTeX result end
`;
  assert.deepEqual(parseView(output), { page: 2, x: 133.768356, y: 156.585541 - 6.918498, width: 343.71106, height: 6.918498 });
});

test('parseView covers the whole typeset line when synctex answers with a part of it first', () => {
  // Real output for the line of "q_t = \frac{..}{..}, \qquad r = \frac{..}{..}" in a displayed formula: the first box
  // is the left fraction alone, the second the line. The mark in the PDF covered the left fraction only.
  const record = (page, h, v, W, H) => `Output:/tmp/out/main.pdf\nPage:${page}\nx:${h}\ny:${v}\nh:${h}\nv:${v}\nW:${W}\nH:${H}\nbefore:\noffset:0\nmiddle:\nafter:\n`;
  // Rounded to a millionth of a point: the edges of the line are sums and differences of those of its boxes.
  const view = (...records) => Object.fromEntries(Object.entries(parseView(`SyncTeX result begin\n${records.join('')}SyncTeX result end\n`)).map(([key, value]) => [key, Number(value.toFixed(6))]));
  const fraction = record(1, 251.668518, 158.938568, 41.986942, 23.177685);
  const line = record(1, 230.429977, 158.938568, 150.387833, 23.177685);
  assert.deepEqual(view(fraction, line), { page: 1, x: 230.429977, y: 135.760883, width: 150.387833, height: 23.177685 });
  // A box that sits higher or lower inside the line (an exponent set as text) is still a part of it.
  const exponent = record(1, 300, 150, 20, 6);
  assert.deepEqual(view(exponent, line), { page: 1, x: 230.429977, y: 135.760883, width: 150.387833, height: 23.177685 });
  // What is not on that line stays out: the next line of the paragraph, where the source line goes on, and other pages.
  const first = record(2, 133.768356, 156.585541, 343.71106, 6.918498);
  const next = record(2, 133.768356, 168.540741, 343.71106, 6.918498);
  const expected = { page: 2, x: 133.768356, y: 149.667043, width: 343.71106, height: 6.918498 };
  assert.deepEqual(view(first, next, record(3, 0, 156.585541, 600, 6.918498)), expected);
  // Lines set tight, with a tall letter reaching into the line above, are two lines still.
  assert.deepEqual(view(first, record(2, 100, 166, 400, 12)), expected);
});

test('parseViewLines gives every typeset line the source line is on, each once', () => {
  // The text of a comment over a paragraph is all recorded under one source line: the band of its note must cover the paragraph.
  const record = (page, h, v, W, H) => `Output:/tmp/out/main.pdf\nPage:${page}\nh:${h}\nv:${v}\nW:${W}\nH:${H}\n`;
  const lines = parseViewLines(`SyncTeX result begin\n${[record(1, 140, 160, 40, 7), record(1, 134, 160, 344, 7), record(1, 134, 172, 344, 7), record(1, 134, 172, 344, 7), record(2, 134, 60, 344, 7)].join('')}SyncTeX result end\n`);
  assert.deepEqual(lines, [{ page: 1, x: 134, y: 153, width: 344, height: 7 }, { page: 1, x: 134, y: 165, width: 344, height: 7 }, { page: 2, x: 134, y: 53, width: 344, height: 7 }]);
  assert.deepEqual(parseViewLines('SyncTeX result begin\nSyncTeX result end\n'), []);
  // The lines of several source lines, put together: a typeset line that two of them share counts once, and none of the lists is changed.
  const mine = [{ page: 1, x: 134, y: 165, width: 100, height: 7 }];
  assert.deepEqual(typesetLines([...lines.slice(0, 2), ...mine]), lines.slice(0, 2));
  assert.deepEqual(mine, [{ page: 1, x: 134, y: 165, width: 100, height: 7 }]);
});

test('parseEdit gives the source file and line for a place in the PDF', () => {
  const output = `SyncTeX result begin
Output:/tmp/out/main.pdf
Input:/home/me/paper/./sections/one.tex
Line:5
Column:-1
Offset:0
Context:
SyncTeX result end
`;
  assert.deepEqual(parseEdit(output), { file: '/home/me/paper/./sections/one.tex', line: 5 });
});

test('a lookup that found nothing is null, not a half-filled answer', () => {
  // synctex prints usage text and no result when the place is unknown.
  assert.equal(parseView('SyncTeX result begin\nSyncTeX result end\n'), null);
  assert.equal(parseView('SyncTeX ERROR: No SyncTeX available for x.pdf'), null);
  assert.equal(parseEdit('SyncTeX result begin\nSyncTeX result end\n'), null);
  assert.equal(parseEdit('usage: synctex edit -o page:x:y:file'), null);
});

test('changedSources names the source files that made latexmk build again', () => {
  // Real latexmk output, shortened. Later passes rerun because of files TeX
  // wrote itself (changed_gen): those are not a reason the user can act on.
  const output = `Latexmk: applying rule 'pdflatex'...
Rule 'pdflatex':  Reasons for rerun
Changed files or newly in use/created:
  main.tex
  sections/body one.tex
Category 'changed_user':
  main.tex
  sections/body one.tex

------------
Run number 1 of rule 'pdflatex'
Rule 'pdflatex':  Reasons for rerun
Changed files or newly in use/created:
  out/main.aux
  out/main.toc
Category 'changed_gen':
  out/main.aux
  out/main.toc

------------
Run number 2 of rule 'pdflatex'
`;
  assert.deepEqual(changedSources(output), ['main.tex', 'sections/body one.tex']);
});

test('changedSources is empty when latexmk had nothing to do', () => {
  assert.deepEqual(changedSources("Latexmk: Nothing to do for 'main.tex'.\nLatexmk: All targets (out/main.pdf) are up-to-date\n"), []);
  assert.deepEqual(changedSources(''), []);
});
