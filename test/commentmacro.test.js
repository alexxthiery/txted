import { test } from 'node:test';
import assert from 'node:assert/strict';
import { macroName, definitionLine, locateDefinition, needsDefinition, definitionInsertion, definitionRemoval, definitionConversion } from '../src/text/commentmacro.js';
import { TEX, MD } from './helpers.js';

const NOTE = { open: '\\note{', mid: '}{', close: '}', balanced: true };
const ANGLE = { open: '<<', mid: ' || ', close: '>>', balanced: false };
const LINE = '\\providecommand{\\cmt}[2]{#1}% txted: the paper builds with comments in it';
const apply = (text, { from, to = from, insert }) => text.slice(0, from) + insert + text.slice(to);

test('definitionLine writes the documented line, and locateDefinition finds that line only', () => {
  // docs/comment-format.md shows this line: an agent that removes the last comment of a file looks for it.
  assert.equal(definitionLine('cmt'), LINE);
  const text = `% !TEX root = main.tex\n${LINE}\nText.\n`;
  assert.deepEqual(locateDefinition(text, 'cmt'), { from: 23, to: 23 + LINE.length });
  // A definition the author wrote is theirs: it is never taken out with the last comment.
  assert.equal(locateDefinition('\\providecommand{\\cmt}[2]{#1}\nText.\n', 'cmt'), null);
  assert.equal(locateDefinition(text, 'note'), null, 'the line of another macro');
  assert.equal(locateDefinition(`Text \\verb|${LINE}|\n`, 'cmt'), null, 'the line starts its line');
});

test('macroName names the macro of a syntax, and no syntax that is not a macro of two arguments', () => {
  assert.equal(macroName(TEX), 'cmt');
  assert.equal(macroName(NOTE), 'note');
  for (const syntax of [MD, ANGLE, { ...TEX, balanced: false }, { ...TEX, mid: '}[' }, { open: '\\cmt[', mid: ']{', close: '}', balanced: true }, { open: '{\\cmt{', mid: '}{', close: '}}', balanced: true }]) {
    assert.equal(macroName(syntax), null, JSON.stringify(syntax));
  }
});

test('needsDefinition: a file needs the line when nothing defines its comment macro', () => {
  // Without a definition TeX stops at the first comment: "Undefined control sequence".
  assert.equal(needsDefinition('A \\cmt{word}{note}.\n', TEX), true);
  for (const defined of ['\\newcommand{\\cmt}[2]{#1}', '\\newcommand\\cmt[2]{#1}', '\\renewcommand*{\\cmt}[2]{#1}', '\\providecommand{\\cmt}[2]{#1}', '\\DeclareRobustCommand{\\cmt}[2]{#1}',
    '\\NewDocumentCommand{\\cmt}{mm}{#1}', '\\long\\def\\cmt#1#2{#1}', '\\let\\cmt\\other', LINE]) {
    assert.equal(needsDefinition(`${defined}\nA \\cmt{word}{note}.\n`, TEX), false, defined);
  }
  assert.equal(needsDefinition('% \\newcommand{\\cmt}[2]{#1}\nA \\cmt{word}{note}.\n', TEX), true, 'a definition that is commented out defines nothing');
  assert.equal(needsDefinition('\\newcommand{\\cmtx}[2]{#1}\\def\\other{\\cmt}\n', TEX), true, 'another command, and a use of the macro in a definition');
  // The preamble of the paper, or a chapter read before this one, defines it.
  assert.equal(needsDefinition('A \\cmt{word}{note}.\n', TEX, ['cmt', 'other']), false);
  assert.equal(needsDefinition('A \\note{word}{note}.\n', NOTE, ['cmt']), true);
  assert.equal(needsDefinition('A <<word || note>>.\n', ANGLE), false, 'no macro, nothing to define');
});

test('definitionInsertion puts the line after \\begin{document}, and at the top of a file that has none', () => {
  // In the preamble it would be lost on a subfile built from its main file, and before the
  // packages of the paper it would make a \newcommand{\cmt} in one of them fail.
  const main = '\\documentclass{article}\n\\usepackage{own}\n% \\begin{document}\n\\begin{document}\nText.\n\\end{document}\n';
  assert.equal(apply(main, definitionInsertion(main, 'cmt')), `\\documentclass{article}\n\\usepackage{own}\n% \\begin{document}\n\\begin{document}\n${LINE}\nText.\n\\end{document}\n`);
  // A chapter: after the lines that must stay first ("% !TEX root"), before everything else.
  const chapter = '% !TEX root = ../main.tex\n% second line\n\\section{A}\nText.\n';
  assert.equal(apply(chapter, definitionInsertion(chapter, 'cmt')), `% !TEX root = ../main.tex\n% second line\n${LINE}\n\\section{A}\nText.\n`);
  assert.equal(apply('Text.', definitionInsertion('Text.', 'note')), '\\providecommand{\\note}[2]{#1}% txted: the paper builds with comments in it\nText.');
  assert.equal(apply('% only this', definitionInsertion('% only this', 'cmt')), `% only this\n${LINE}\n`);
  assert.equal(apply('\\begin{document}', definitionInsertion('\\begin{document}', 'cmt')), `\\begin{document}\n${LINE}`);
});

test('definitionRemoval takes out the line txted wrote, with its line break, and nothing else', () => {
  const text = `\\begin{document}\n${LINE}\nText.\n`;
  assert.deepEqual(definitionRemoval(text, TEX).map((change) => apply(text, change)), ['\\begin{document}\nText.\n']);
  assert.deepEqual(definitionRemoval('\\newcommand{\\cmt}[2]{#1}\nText.\n', TEX), []);
  assert.deepEqual(definitionRemoval(text, NOTE), [], 'the line of another macro stays');
  assert.deepEqual(definitionRemoval(text, ANGLE), []);
});

test('definitionConversion: the line follows the comments into another syntax', () => {
  // The comments are rewritten as \note{..}{..}: a line that still defined \cmt would leave \note undefined.
  const text = `${LINE}\nA \\cmt{word}{note}.\n`;
  const changed = (source, before, after, elsewhere) => definitionConversion(source, before, after, elsewhere).reduce(apply, source);
  assert.equal(changed(text, TEX, NOTE), '\\providecommand{\\note}[2]{#1}% txted: the paper builds with comments in it\nA \\cmt{word}{note}.\n');
  assert.equal(changed(text, TEX, ANGLE), 'A \\cmt{word}{note}.\n', 'no macro any more: no line');
  // The author defined \cmt by hand: that stays, and \note gets its line unless the paper defines it.
  const hand = '\\newcommand{\\cmt}[2]{#1}\nA \\cmt{word}{note}.\n';
  assert.equal(changed(hand, TEX, NOTE), `\\providecommand{\\note}[2]{#1}% txted: the paper builds with comments in it\n${hand}`);
  assert.equal(changed(hand, TEX, NOTE, ['note']), hand);
  assert.equal(changed('A <<word || note>>.\n', ANGLE, TEX), `${LINE}\nA <<word || note>>.\n`);
});
