import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLog, changedSources } from '../src/text/texlog.js';
import { parseView, parseEdit } from '../src/text/synctex.js';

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
