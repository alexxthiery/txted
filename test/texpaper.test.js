import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { projectComments, projectStructure } from '../server/texpaper.js';
import { saveDraft } from '../server/drafts.js';
import { saveConfig, defaultConfig } from '../server/config.js';
import { InvalidInput } from '../server/errors.js';
import { tempDir } from './helpers.js';

const MAIN = '\\documentclass{article}\n\\begin{document}\n';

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
    { path: path.join(dir, 'main.tex'), name: 'main.tex', draft: false, comments: [{ line: 3, text: 'opening', comment: 'too long?' }] },
    { path: path.join(dir, 'chapters/a.tex'), name: 'chapters/a.tex', draft: false, comments: [{ line: 3, text: 'claim', comment: 'cite' }] },
    { path: path.join(dir, 'sections/a1.tex'), name: 'sections/a1.tex', draft: false, comments: [
      { line: 3, text: '$\\frac{1}{2}$', comment: 'check the factor' }, { line: 3, text: 'again', comment: 'twice on a line' }] },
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
  assert.deepEqual(listed.comments, [{ line: 2, text: 'text', comment: 'edited, unsaved' }, { line: 2, text: 'more', comment: 'added' }]);
});

test('comments are found with the delimiters of the settings', (t) => {
  const dir = paper(t, { 'main.tex': `${MAIN}A \\todo{word}{fix} and a \\cmt{b}{c}.\n\\end{document}\n` });
  const home = tempDir(t);
  const config = defaultConfig();
  config.syntax.tex = { ...config.syntax.tex, open: '\\todo{' };
  saveConfig(home, config);
  assert.deepEqual(projectComments(home, path.join(dir, 'main.tex')).files[0].comments, [{ line: 3, text: 'word', comment: 'fix' }]);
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
