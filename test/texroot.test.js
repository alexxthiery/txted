import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { findProject } from '../server/texroot.js';
import { InvalidInput } from '../server/errors.js';
import { tempDir } from './helpers.js';

/** Write a tree of files: {'main.tex': '...', 'sections/a.tex': '...'}. */
function tree(t, files) {
  const dir = fs.realpathSync(tempDir(t));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}
const MAIN = '\\documentclass{article}\n\\begin{document}\n';

test('a file with \\documentclass is its own main document', (t) => {
  const dir = tree(t, { 'paper.tex': `${MAIN}\\input{sections/a}\n\\end{document}`, 'sections/a.tex': 'A' });
  assert.equal(findProject(path.join(dir, 'paper.tex')).root, path.join(dir, 'paper.tex'));
});

test('a section is compiled through the main file that includes it, not through a neighbour that does not', (t) => {
  // "The first file with \documentclass" would compile the wrong paper.
  const dir = tree(t, {
    'a-other.tex': `${MAIN}\\input{sections/unrelated}\\end{document}`,
    'main.tex': `${MAIN}\\input{preamble}\n\\include{sections/intro}\n\\end{document}`,
    'preamble.tex': '\\usepackage{amsmath}',
    'sections/intro.tex': '\\section{Intro}',
    'sections/unrelated.tex': 'x',
  });
  assert.equal(findProject(path.join(dir, 'sections/intro.tex')).root, path.join(dir, 'main.tex'));
  assert.equal(findProject(path.join(dir, 'preamble.tex')).root, path.join(dir, 'main.tex'));
});

test('includes are followed through several levels, relative to the folder of the main file', (t) => {
  // TeX resolves \input from where it runs, not from the including file.
  const dir = tree(t, {
    'thesis.tex': `${MAIN}\\input{chapters/one}\\end{document}`,
    'chapters/one.tex': '\\chapter{One}\\input{chapters/parts/detail}',
    'chapters/parts/detail.tex': 'deep',
  });
  const project = findProject(path.join(dir, 'chapters/parts/detail.tex'));
  assert.equal(project.root, path.join(dir, 'thesis.tex'));
  assert.deepEqual([...project.files].sort(), ['chapters/one.tex', 'chapters/parts/detail.tex', 'thesis.tex'].map((f) => path.join(dir, f)));
});

test('the folders of \\include targets are reported, since TeX writes an .aux file in each', (t) => {
  const dir = tree(t, {
    'main.tex': `${MAIN}\\include{sections/a}\\include{appendix/proofs/b}\\input{inputs/c}\\end{document}`,
    'sections/a.tex': 'a', 'appendix/proofs/b.tex': 'b', 'inputs/c.tex': 'c',
  });
  assert.deepEqual(findProject(path.join(dir, 'main.tex')).auxFolders.sort(), ['appendix/proofs', 'sections']);
});

test('the documents named by \\externaldocument are reported, and are not part of this one', (t) => {
  // Volume II reads the labels of Volume I: Volume I must be built first, but
  // its files do not belong in the outline or the comments of Volume II.
  const dir = tree(t, {
    'two.tex': `${MAIN}\\input{preamble/refs}\\end{document}`,
    'preamble/refs.tex': ['one', 'two', 'gone', 'fragment', 'elsewhere/three', 'redirected'].map((name) => `\\externaldocument[x-]{${name}}`).join('\n'),
    'one.tex': `${MAIN}\\end{document}`,
    'fragment.tex': 'no documentclass: nothing that can be built',
    'elsewhere/three.tex': `${MAIN}\\end{document}`,
    'redirected.tex': `% !TEX root = one.tex\n${MAIN}\\end{document}`,
  });
  const project = findProject(path.join(dir, 'two.tex'));
  assert.deepEqual(project.externals, [path.join(dir, 'one.tex')]);
  assert.deepEqual([...project.files].sort(), [path.join(dir, 'preamble/refs.tex'), path.join(dir, 'two.tex')]);
});

test('a "% !TEX root" line decides, even against a file that looks like the main one', (t) => {
  const dir = tree(t, {
    'main.tex': `${MAIN}\\input{sections/a}\\end{document}`,
    'variants/short.tex': `${MAIN}\\input{sections/a}\\end{document}`,
    'sections/a.tex': '% !TEX root = ../variants/short.tex\nA',
  });
  assert.equal(findProject(path.join(dir, 'sections/a.tex')).root, path.join(dir, 'variants/short.tex'));
});

test('a "% !TEX root" line that names a missing file is an error that names it', (t) => {
  const dir = tree(t, { 'a.tex': '% !TEX root = ../gone.tex\nA' });
  assert.throws(() => findProject(path.join(dir, 'a.tex')), (error) => error instanceof InvalidInput && /gone\.tex/.test(error.message) && /does not exist/.test(error.message));
});

test('a bibliography file finds the paper that cites it', (t) => {
  const dir = tree(t, { 'main.tex': `${MAIN}\\bibliography{refs}\\end{document}`, 'refs.bib': '@book{a,}' });
  assert.equal(findProject(path.join(dir, 'refs.bib')).root, path.join(dir, 'main.tex'));
});

test('with no main document in reach, the error says how to name one', (t) => {
  const dir = tree(t, { 'notes/fragment.tex': '\\section{Loose}', 'notes/other.tex': `${MAIN}\\end{document}` });
  assert.throws(() => findProject(path.join(dir, 'notes/fragment.tex')),
    (error) => error instanceof InvalidInput && /fragment\.tex/.test(error.message) && /% !TEX root = /.test(error.message));
});

test('files that include each other do not hang the search', (t) => {
  const dir = tree(t, { 'main.tex': `${MAIN}\\input{a}\\end{document}`, 'a.tex': '\\input{b}', 'b.tex': '\\input{a}' });
  assert.equal(findProject(path.join(dir, 'b.tex')).root, path.join(dir, 'main.tex'));
});
