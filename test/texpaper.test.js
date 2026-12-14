import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { projectComments, projectStructure, commentSyntaxes, paperSyntax, commentSpans, paperCommands } from '../server/texpaper.js';
import { saveDraft } from '../server/drafts.js';
import { saveConfig, defaultConfig } from '../server/config.js';
import { InvalidInput } from '../server/errors.js';
import { tempDir } from './helpers.js';

const MAIN = '\\documentclass{article}\n\\begin{document}\n';
const NOTE_LINE = '% txted comments (matched braces): \\note{TEXT}{COMMENT}';

function paper(t, files) {
  const dir = fs.realpathSync(tempDir(t));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

test('the comments of a paper are listed for every file, in the order the paper reads', (t) => {
  // Opened on main.tex, a paper made of \input files would otherwise show no comment at all.
  const dir = paper(t, {
    'main.tex': `${MAIN}An \\cmt{opening}{too long?} line.\n\\input{chapters/a}\n\\input{chapters/b}\n\\bibliography{refs}\n\\end{document}\n`,
    'chapters/a.tex': '\\section{A}\n\\input{sections/a1}\nAfter: \\cmt{claim}{cite}.\n',
    'sections/a1.tex': 'x\ny\nDeep \\cmt{$\\frac{1}{2}$}{check the factor} here, and \\cmt{again}{twice on a line}.\n',
    'chapters/b.tex': '\\section{B}\nNothing to say.\n',
    'refs.bib': '@book{k, title = {A \\cmt{title}{not a comment of the paper}}}\n',
  });
  const listing = projectComments(tempDir(t), path.join(dir, 'chapters/a.tex'));
  assert.equal(listing.root, path.join(dir, 'main.tex'));
  assert.deepEqual(listing.files, [
    { path: path.join(dir, 'main.tex'), name: 'main.tex', draft: false, comments: [{ line: 3, text: 'opening', comment: 'too long?', lastLine: 3 }] },
    { path: path.join(dir, 'chapters/a.tex'), name: 'chapters/a.tex', draft: false, comments: [{ line: 3, text: 'claim', comment: 'cite', lastLine: 3 }] },
    { path: path.join(dir, 'sections/a1.tex'), name: 'sections/a1.tex', draft: false, comments: [
      { line: 3, text: '$\\frac{1}{2}$', comment: 'check the factor', lastLine: 3 }, { line: 3, text: 'again', comment: 'twice on a line', lastLine: 3 }] },
    { path: path.join(dir, 'chapters/b.tex'), name: 'chapters/b.tex', draft: false, comments: [] },
  ]);
});

test('a file with unsaved work is listed as the editor will show it, not as it is on disk', (t) => {
  // A comment added a minute ago in another file, kept as a draft when that
  // file was left, must not be missing from the list.
  const dir = paper(t, { 'main.tex': `${MAIN}\\input{intro}\\end{document}\n`, 'intro.tex': 'Old \\cmt{text}{on disk}.\n' });
  const home = tempDir(t);
  const intro = path.join(dir, 'intro.tex');
  saveDraft(home, intro, { content: 'New line.\nOld \\cmt{text}{edited, unsaved} and \\cmt{more}{added}.\n', baseMtimeMs: fs.statSync(intro).mtimeMs });
  const [, listed] = projectComments(home, path.join(dir, 'main.tex')).files;
  assert.equal(listed.draft, true);
  assert.deepEqual(listed.comments, [{ line: 2, text: 'text', comment: 'edited, unsaved', lastLine: 2 }, { line: 2, text: 'more', comment: 'added', lastLine: 2 }]);
});

test('each file of the paper is read with its own syntax: its line, the default, then the settings', (t) => {
  // A paper written by several people, each file where its author left it.
  const dir = paper(t, {
    'main.tex': `${MAIN}A \\todo{word}{fix}.\n\\input{theirs}\\input{standard}\\input{broken}\n\\end{document}\n`,
    'theirs.tex': '% txted comments (matched braces): \\note{TEXT}{COMMENT}\nA \\note{claim}{cite} and \\todo{not}{one}.\n',
    'standard.tex': 'A \\cmt{b}{c} and \\todo{not}{one}.\n',
    'broken.tex': '% txted comments: \\note{TEXT}\nA \\todo{d}{e}.\n',
  });
  const home = tempDir(t);
  const config = defaultConfig();
  config.syntax.tex = { ...config.syntax.tex, open: '\\todo{' };
  saveConfig(home, config);
  const [main, theirs, standard, broken] = projectComments(home, path.join(dir, 'main.tex')).files;
  assert.deepEqual(main.comments, [{ line: 3, text: 'word', comment: 'fix', lastLine: 3 }]);
  assert.deepEqual(theirs.comments, [{ line: 2, text: 'claim', comment: 'cite', lastLine: 2 }]);
  assert.deepEqual(standard.comments, [{ line: 1, text: 'b', comment: 'c', lastLine: 1 }]);
  assert.match(broken.problem, /Line 1 .*TEXT and COMMENT/);
  assert.deepEqual(commentSyntaxes([main, theirs, standard, broken].map((file) => file.path), config.syntax.tex).map((syntax) => syntax.open),
    ['\\todo{', '\\note{', '\\cmt{'], 'what the build must color: the setting first, then what the files use');
});

test('a file with no main document in reach is refused, so that the page lists that file alone', (t) => {
  const dir = paper(t, { 'loose.tex': 'A \\cmt{b}{c}.\n' });
  assert.throws(() => projectComments(tempDir(t), path.join(dir, 'loose.tex')), InvalidInput);
});

test('one unreadable file does not hide the comments of the others', (t) => {
  const dir = paper(t, { 'main.tex': `${MAIN}\\cmt{a}{b}\n\\input{broken}\\end{document}\n` });
  fs.writeFileSync(path.join(dir, 'broken.tex'), Buffer.from([0x00, 0xff, 0xfe, 0x00, 0x01]));
  const { files } = projectComments(tempDir(t), path.join(dir, 'main.tex'));
  assert.equal(files[0].comments.length, 1);
  assert.deepEqual(files[1].comments, []);
  assert.match(files[1].problem, /broken\.tex/);
});

test('the structure of a paper is given per file: its headings and where it pulls in other files', (t) => {
  // The page puts these together in reading order, with the open file taken from the editor.
  const dir = paper(t, {
    'main.tex': `${MAIN}\\section{Intro}\n\\input{chapters/a}\n\\section{End}\n\\bibliography{refs}\n\\end{document}\n`,
    'chapters/a.tex': '\\section{A}\ntext\n\\input{sections/a1}\n',
    'sections/a1.tex': '\\subsection{Deep}\n',
    'refs.bib': '',
  });
  const { root, files } = projectStructure(tempDir(t), path.join(dir, 'sections/a1.tex'));
  assert.equal(root, path.join(dir, 'main.tex'));
  assert.deepEqual(files.map((file) => [file.name, file.headings.map((h) => [h.level, h.title, h.line]), file.includes]), [
    ['main.tex', [[2, 'Intro', 2], [2, 'End', 4]], [{ path: path.join(dir, 'chapters/a.tex'), line: 3 }]],
    ['chapters/a.tex', [[2, 'A', 0]], [{ path: path.join(dir, 'sections/a1.tex'), line: 2 }]],
    ['sections/a1.tex', [[3, 'Deep', 0]], []],
  ]);
});

test('the structure of a file with unsaved work is that of its draft', (t) => {
  const dir = paper(t, { 'main.tex': `${MAIN}\\input{part}\\end{document}\n`, 'part.tex': '\\section{Old title}\n' });
  const home = tempDir(t);
  saveDraft(home, path.join(dir, 'part.tex'), { content: 'A line.\n\\section{New title}\n', baseMtimeMs: 1 });
  const part = projectStructure(home, path.join(dir, 'main.tex')).files[1];
  assert.deepEqual(part.headings.map((h) => [h.title, h.line]), [['New title', 1]]);
});

test('a paper has one syntax, that of its first file with comments, and a file without comments follows it', (t) => {
  // The preamble of a paper defines one comment macro: a file given another one breaks the paper for its authors.
  const dir = paper(t, {
    'main.tex': `${MAIN}\\input{sections/a}\\input{sections/b}\\input{sections/hand}\n\\end{document}\n`,
    'sections/a.tex': `${NOTE_LINE}\nA \\note{claim}{cite}.\n`,
    'sections/b.tex': '\\section{B}\nNothing yet.\n',
    'sections/hand.tex': 'Typed by hand: \\note{word}{no line above}.\n',
    'loose/alone.tex': 'In no paper.\n',
  });
  const home = tempDir(t);
  const setting = defaultConfig().syntax.tex;
  for (const name of ['main.tex', 'sections/a.tex', 'sections/b.tex']) {
    assert.equal(paperSyntax(path.join(dir, name), setting, home)?.open, '\\note{', name);
  }
  assert.equal(paperSyntax(path.join(dir, 'loose/alone.tex'), setting, home), null, 'a file in no paper: the setting decides');
  // Written by hand as the paper is, without a line: listed, and colored by the build.
  const hand = projectComments(home, path.join(dir, 'main.tex')).files[3];
  assert.deepEqual(hand.comments, [{ line: 1, text: 'word', comment: 'no line above', lastLine: 1 }]);
  fs.writeFileSync(path.join(dir, 'sections/a.tex'), 'No comment left.\n');
  assert.equal(paperSyntax(path.join(dir, 'sections/b.tex'), setting, home), null, 'a paper without comments has no syntax yet');
  assert.deepEqual(projectComments(home, path.join(dir, 'main.tex')).files[3].comments, []);
});

test('the syntax of a paper counts the unsaved work of its files, as opening them would show it', (t) => {
  // A first comment made in one file a minute ago decides how the next file is written, saved or not.
  const dir = paper(t, { 'main.tex': `${MAIN}\\input{a}\\input{b}\\end{document}\n`, 'a.tex': 'Text.\n', 'b.tex': 'Text.\n' });
  const home = tempDir(t);
  const setting = defaultConfig().syntax.tex;
  saveDraft(home, path.join(dir, 'a.tex'), { content: '% txted comments (matched braces): \\note{TEXT}{COMMENT}\nA \\note{word}{new}.\n', baseMtimeMs: 1 });
  assert.equal(paperSyntax(path.join(dir, 'b.tex'), setting, home)?.open, '\\note{');
  assert.equal(paperSyntax(path.join(dir, 'b.tex'), setting), null, 'on disk, which is what the command line and TeX read, there is none yet');
});

test('a subfile follows the syntax of the paper it is a part of', (t) => {
  // A subfile has a \documentclass of its own and builds alone, but its preamble is that of the
  // main file: taken for a paper by itself, its first comment would get a macro defined nowhere.
  const dir = paper(t, {
    'main.tex': '\\documentclass{article}\n\\usepackage{subfiles}\n\\begin{document}\n\\subfile{sections/a}\n\\subfile{sections/b}\n\\end{document}\n',
    'sections/a.tex': `${NOTE_LINE}\n\\documentclass[../main.tex]{subfiles}\n\\begin{document}\nA \\note{claim}{cite}.\n\\end{document}\n`,
    'sections/b.tex': '\\documentclass[../main]{subfiles}\n\\begin{document}\nNothing yet.\n\\end{document}\n',
    'sections/orphan.tex': '\\documentclass[../gone.tex]{subfiles}\n\\begin{document}\nNothing.\n\\end{document}\n',
  });
  const setting = defaultConfig().syntax.tex;
  assert.equal(paperSyntax(path.join(dir, 'sections/b.tex'), setting)?.open, '\\note{');
  assert.equal(paperSyntax(path.join(dir, 'sections/orphan.tex'), setting), null, 'a main file that is not there decides nothing: TeX reports it');
});

test('commentSpans says which lines TeX records under another: those of a comment that runs over several', (t) => {
  // TeX reads the text of \cmt{...}{...} as an argument, whole, and records all of it under the line the comment ends on.
  const dir = tempDir(t);
  const write = (name, text) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
  write('main.tex', '\\documentclass{article}\n\\begin{document}\nOne \\cmt{a}{b} line.\n\\cmt{Two\nlines}{of\nit} here.\n\\input{part}\n\\end{document}\n');
  write('part.tex', 'Text\n\n\\cmt{A\nB\nC}{d}\n');
  const home = tempDir(t);
  const spans = commentSpans(home, path.join(dir, 'part.tex'));
  assert.deepEqual(spans.get(path.join(dir, 'main.tex')), [{ first: 4, last: 6 }], 'a comment on one line is recorded where it is');
  assert.deepEqual(spans.get(path.join(dir, 'part.tex')), [{ first: 3, last: 5 }]);
  // The paper lists, for each comment, the line it ends on: the notes beside the PDF ask for the whole stretch.
  assert.deepEqual(projectComments(home, path.join(dir, 'main.tex')).files[0].comments.map((c) => [c.line, c.lastLine]), [[3, 3], [4, 6]]);
  // The PDF was built from the files on disk: unsaved work in a draft is not in it.
  saveDraft(home, path.join(dir, 'part.tex'), { content: 'Text\n', baseMtimeMs: 1 });
  assert.deepEqual(commentSpans(home, path.join(dir, 'part.tex')).get(path.join(dir, 'part.tex')), [{ first: 3, last: 5 }]);
});

test('paperCommands lists what the other files of the paper define', (t) => {
  // A file whose comment macro the preamble defines gets no definition of its own.
  const dir = tempDir(t);
  const write = (name, text) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
  write('main.tex', '\\documentclass{article}\n\\newcommand{\\cmt}[2]{#1}\n\\begin{document}\n\\input{a}\\input{b}\\subfile{sub}\n\\end{document}\n');
  write('a.tex', '\\newcommand{\\R}{\\mathbb{R}}\nA.\n');
  write('b.tex', '\\def\\mine{x}\nB.\n');
  write('sub.tex', '\\documentclass[main]{subfiles}\n\\begin{document}\nSub.\n\\end{document}\n');
  write('alone.tex', 'In no paper.\n');
  const home = tempDir(t);
  assert.deepEqual(paperCommands(path.join(dir, 'b.tex'), home), ['R', 'cmt'], 'not what the file itself defines: the page sees that in the text being edited');
  assert.deepEqual(paperCommands(path.join(dir, 'main.tex'), home), ['R', 'mine']);
  assert.deepEqual(paperCommands(path.join(dir, 'sub.tex'), home), ['R', 'cmt', 'mine'], 'a subfile has the preamble of its main file');
  assert.deepEqual(paperCommands(path.join(dir, 'alone.tex'), home), []);
  // Unsaved work counts, as everywhere in the editor: a definition just typed into the preamble.
  saveDraft(home, path.join(dir, 'a.tex'), { content: '\\newcommand{\\note}[2]{#1}\nA.\n', baseMtimeMs: 1 });
  assert.deepEqual(paperCommands(path.join(dir, 'b.tex'), home), ['cmt', 'note']);
});
