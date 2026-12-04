import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SYNTAX, sameSyntax, syntaxLine, readComments, withoutSyntaxLine, declarationProblem,
  needsLine, lineInsertion, lineRemoval, conversion, sharedSyntax,
} from '../src/text/filesyntax.js';
import { MD, TEX } from './helpers.js';

// Syntaxes a colleague might have set instead of the defaults.
const ANGLE = { open: '<<', mid: ' || ', close: '>>', balanced: false };
const NOTE = { open: '\\note{', mid: '}{', close: '}', balanced: true };
const pairs = (comments) => comments.map((c) => [c.text, c.body]);
const apply = (text, changes) => [...changes].sort((a, b) => b.from - a.from)
  .reduce((result, { from, to = from, insert }) => result.slice(0, from) + insert + result.slice(to), text);

test('the defaults of the text layer are the ones the tests and the docs use', () => {
  assert.ok(sameSyntax(DEFAULT_SYNTAX.md, MD) && sameSyntax(DEFAULT_SYNTAX.tex, TEX));
});

test('the syntax line shows a comment on the words TEXT and COMMENT, in a comment of the language', () => {
  assert.equal(syntaxLine(ANGLE, 'md'), '<!-- txted comments: <<TEXT || COMMENT>> -->');
  assert.equal(syntaxLine(NOTE, 'tex'), '% txted comments (matched braces): \\note{TEXT}{COMMENT}');
  assert.equal(syntaxLine(MD, 'md'), '<!-- txted comments: {{ TEXT [[COMMENT]] }} -->');
});

test('a file with a syntax line is read with that syntax, whatever this machine is set to', () => {
  // The bug this prevents: a colleague changed the delimiters, and on a
  // machine with the defaults their comments were plain text.
  const md = `${syntaxLine(ANGLE, 'md')}\n# Title\n\nThe <<estimator || biased?>> is fine.\n`;
  for (const setting of [MD, ANGLE, { ...ANGLE, open: '((' }]) {
    const read = readComments(md, 'md', setting);
    assert.deepEqual([read.source, read.problem, pairs(read.comments)], ['line', null, [['estimator', 'biased?']]]);
    assert.ok(sameSyntax(read.syntax, ANGLE));
    assert.equal(md.slice(read.line.from, read.line.to), syntaxLine(ANGLE, 'md'));
  }
  const tex = `% !TEX root = main.tex\n${syntaxLine(NOTE, 'tex')}\nA \\note{claim}{cite \\emph{this}} here, \\cmt{not}{a comment}.\n`;
  const read = readComments(tex, 'tex', TEX);
  assert.deepEqual(pairs(read.comments), [['claim', 'cite \\emph{this}']]);
  assert.equal(read.syntax.balanced, true);
});

test('the example in the syntax line is not a comment, and no position moves', () => {
  // "\note{TEXT}{COMMENT}" has the shape of a comment. Listed as one, every
  // index after it would be off by one between the editor and the preview.
  const text = `Before \\note{a}{b}.\n${syntaxLine(NOTE, 'tex')}\nAfter \\note{c}{d}.\n`;
  const read = readComments(text, 'tex', TEX);
  assert.deepEqual(pairs(read.comments), [['a', 'b'], ['c', 'd']]);
  assert.equal(text.slice(read.comments[1].from, read.comments[1].to), '\\note{c}{d}');
  const masked = withoutSyntaxLine(text, 'tex');
  assert.equal(masked.length, text.length);
  assert.equal(masked.split('\n')[1].trim(), '');
  assert.equal(withoutSyntaxLine('no line here', 'tex'), 'no line here');
});

test('without a line, a file with comments in the default syntax is read with the default', () => {
  // Someone who changed their setting opens a file written with the defaults.
  const text = 'The {{ estimator [[biased?]] }} and <<this || too>>.\n';
  const read = readComments(text, 'md', ANGLE);
  assert.deepEqual([read.source, read.line, pairs(read.comments)], ['default', null, [['estimator', 'biased?']]]);
  assert.equal(needsLine(read, 'md'), false);
});

test('without a line and without default comments, the setting decides', () => {
  const custom = readComments('Only <<this || one>>.\n', 'md', ANGLE);
  assert.deepEqual([custom.source, pairs(custom.comments)], ['setting', [['this', 'one']]]);
  assert.equal(needsLine(custom, 'md'), true, 'a file in a syntax of one machine must say so');
  const plain = readComments('No comment at all.\n', 'md', MD);
  assert.deepEqual([plain.source, plain.comments, needsLine(plain, 'md')], ['setting', [], false]);
});

test('a line shown as an example inside a code block is not the syntax of the file', () => {
  // Otherwise the page that documents the line would switch its own syntax.
  const text = `Write this:\n\n\`\`\`markdown\n${syntaxLine(ANGLE, 'md')}\n\`\`\`\n\nA {{ real [[comment]] }}.\n`;
  const read = readComments(text, 'md', MD);
  assert.deepEqual([read.source, pairs(read.comments)], ['setting', [['real', 'comment']]]);
  const after = readComments(`~~~\ncode\n~~~\n${syntaxLine(ANGLE, 'md')}\n<<a || b>>\n`, 'md', MD);
  assert.equal(after.source, 'line', 'a block that is closed does not hide what follows');
});

test('a syntax line that cannot be read is reported with its line number, never guessed', () => {
  const cases = {
    '<!-- txted comments <<TEXT || COMMENT>> -->': /Line 2 .*must look like/,
    '<!-- txted comments: <<text || comment>> -->': /TEXT and COMMENT/,
    '<!-- txted comments: TEXT || COMMENT>> -->': /before TEXT/,
    '<!-- txted comments: (TEXTeCOMMENT) -->': /cannot be read back/, // "e" would end the text at the first e
  };
  for (const [line, expected] of Object.entries(cases)) {
    const read = readComments(`# Title\n${line}\nA {{ default [[comment]] }}.\n`, 'md', MD);
    assert.match(read.problem, expected, line);
    assert.deepEqual([read.source, read.line, pairs(read.comments)], ['setting', null, [['default', 'comment']]], 'the rest of the file is read as if the line were not there');
  }
});

test('a setting is refused when no syntax line could say it', () => {
  assert.equal(declarationProblem(ANGLE, 'md'), null);
  assert.equal(declarationProblem(NOTE, 'tex'), null);
  assert.equal(declarationProblem({ ...TEX, balanced: false }, 'tex'), null);
  assert.equal(declarationProblem({ ...ANGLE, close: '>> ' }, 'md'), null, 'spaces at the edges are kept by the line');
  for (const [syntax, type] of [
    [{ ...ANGLE, open: 'TEXT<<' }, 'md'], [{ ...ANGLE, mid: ' COMMENT ' }, 'md'], [{ ...ANGLE, close: '>>\n' }, 'md'],
    [{ ...ANGLE, close: '-->' }, 'md'], [{ ...NOTE, open: '\\TEXT{' }, 'tex'],
  ]) assert.match(declarationProblem(syntax, type), /TEXT and COMMENT/, JSON.stringify(syntax));
});

test('the line is added at the top, after what must stay first', () => {
  const line = syntaxLine(NOTE, 'tex');
  const added = (text, type, syntax) => apply(text, [lineInsertion(text, type, syntax)]);
  assert.equal(added('\\section{A}\ntext\n', 'tex', NOTE), `${line}\n\\section{A}\ntext\n`);
  // "% !TEX root" counts only near the top, and "%&format" only on line 1.
  assert.equal(added('%&pdflatex\n% !TEX root = main.tex\n\\section{A}\n', 'tex', NOTE), `%&pdflatex\n% !TEX root = main.tex\n${line}\n\\section{A}\n`);
  assert.equal(added('% only a comment', 'tex', NOTE), `% only a comment\n${line}\n`);
  assert.equal(added('', 'tex', NOTE), `${line}\n`);
  const mdLine = syntaxLine(ANGLE, 'md');
  assert.equal(added('# Title\n', 'md', ANGLE), `${mdLine}\n# Title\n`);
  // Front matter is only front matter on line 1.
  assert.equal(added('---\ntitle: T\n---\n\n# Title\n', 'md', ANGLE), `---\ntitle: T\n---\n${mdLine}\n\n# Title\n`);
  assert.equal(added('---\ntitle: never closed\n', 'md', ANGLE), `${mdLine}\n---\ntitle: never closed\n`);
});

test('removing the line gives back the text it was added to', () => {
  const there = (text, type, syntax) => {
    const withLine = apply(text, [lineInsertion(text, type, syntax)]);
    return apply(withLine, [lineRemoval(withLine, readComments(withLine, type, syntax).line)]);
  };
  for (const [text, type, syntax] of [['\\section{A}\n', 'tex', NOTE], ['% head\n\\section{A}', 'tex', NOTE], ['---\na: 1\n---\n# T\n', 'md', ANGLE], ['', 'md', ANGLE]]) {
    assert.equal(there(text, type, syntax), text, JSON.stringify(text));
  }
  assert.equal(there('% no line break at the end', 'tex', NOTE), '% no line break at the end\n');
});

test('conversion rewrites every comment in the other syntax and makes the line say so', () => {
  const text = 'A {{ first [[one]] }} and {{second[[two]]}} and {{  third [[ three ]] }}.\n';
  const toAngle = conversion(text, 'md', readComments(text, 'md', MD), ANGLE);
  const angled = apply(text, toAngle.changes);
  assert.equal(angled, `${syntaxLine(ANGLE, 'md')}\nA <<first || one>> and <<second || two>> and <<third || three>>.\n`);
  assert.deepEqual(pairs(readComments(angled, 'md', MD).comments), [['first', 'one'], ['second', 'two'], ['third', 'three']]);

  // To another custom syntax: the line is rewritten in place. To the default: it goes.
  const braces = { open: '[[', mid: '::', close: ']]', balanced: false };
  const rebraced = apply(angled, conversion(angled, 'md', readComments(angled, 'md', MD), braces).changes);
  assert.equal(rebraced, `${syntaxLine(braces, 'md')}\nA [[first::one]] and [[second::two]] and [[third::three]].\n`);
  const back = apply(rebraced, conversion(rebraced, 'md', readComments(rebraced, 'md', MD), MD).changes);
  assert.equal(back, 'A {{ first [[one]] }} and {{ second [[two]] }} and {{ third [[three]] }}.\n');
});

test('conversion of a file without comments only drops a line left behind', () => {
  const text = `${syntaxLine(ANGLE, 'md')}\nNo comment left.\n`;
  assert.equal(apply(text, conversion(text, 'md', readComments(text, 'md', MD), { ...ANGLE, open: '((' }).changes), 'No comment left.\n');
  assert.deepEqual(conversion('Plain.\n', 'md', readComments('Plain.\n', 'md', MD), ANGLE), { changes: [] });
});

test('conversion changes nothing when one comment cannot be written in the new syntax, and names its line', () => {
  // A half-converted file would hold two syntaxes, of which one is lost.
  const text = 'Fine {{ a [[b]] }}.\nBad {{ x || y [[c]] }}.\n';
  const result = conversion(text, 'md', readComments(text, 'md', MD), ANGLE);
  assert.equal(result.changes, undefined);
  assert.match(result.problem, /line 2 .*<<TEXT \|\| COMMENT>>.*delimiter/);
  const tex = 'A \\cmt{b}{50\\% sure, see \\emph{there}}.\n';
  assert.equal(conversion(tex, 'tex', readComments(tex, 'tex', TEX), NOTE).problem, undefined, 'what was valid in one brace syntax is valid in another');
});

test('in a paper, a file without comments is read and written as the other files of the paper are', () => {
  // The bug this prevents: a first comment written with the setting of this machine in a paper
  // whose preamble defines another macro; the paper then no longer compiles for its authors.
  const fresh = readComments('\\section{B}\nNothing yet.\n', 'tex', TEX, NOTE);
  assert.deepEqual([fresh.source, fresh.comments], ['paper', []]);
  assert.ok(sameSyntax(fresh.syntax, NOTE));
  assert.equal(needsLine(fresh, 'tex'), true, 'its first comment brings the line: the file must also read alone');
  // Written by hand as the paper is, with no line.
  const hand = readComments('A \\note{claim}{cite}.\n', 'tex', TEX, NOTE);
  assert.deepEqual([hand.source, pairs(hand.comments)], ['paper', [['claim', 'cite']]]);
  // A paper in the default syntax, on a machine set otherwise: no line is needed.
  const standard = readComments('Nothing yet.\n', 'tex', NOTE, TEX);
  assert.deepEqual([standard.source, needsLine(standard, 'tex')], ['paper', false]);
});

test('a file that has comments keeps their syntax, whatever its paper uses', () => {
  const TODO = { ...NOTE, open: '\\todo{' };
  const source = (text, setting) => readComments(text, 'tex', setting, NOTE).source;
  assert.equal(source('A \\cmt{b}{c} and \\note{d}{e}.\n', TODO), 'default');
  assert.equal(source('A \\todo{b}{c} and \\note{d}{e}.\n', TODO), 'setting');
  assert.equal(source(`${syntaxLine(TODO, 'tex')}\nA \\todo{b}{c} and \\note{d}{e}.\n`, TEX), 'line');
});

test('the syntax of a paper is that of its first file, in reading order, that has comments', () => {
  const noted = `${syntaxLine(NOTE, 'tex')}\nA \\note{claim}{cite}.\n`;
  assert.ok(sameSyntax(sharedSyntax(['No comment.\n', noted, 'A \\cmt{b}{c}.\n'], 'tex', TEX), NOTE));
  assert.ok(sameSyntax(sharedSyntax(['A \\cmt{b}{c}.\n', noted], 'tex', TEX), TEX));
  assert.equal(sharedSyntax(['No comment.\n', ''], 'tex', NOTE), null, 'a paper without comments has none: the setting decides');
  // Comments nothing explains do not count: \todo is no syntax known here.
  assert.ok(sameSyntax(sharedSyntax(['A \\todo{b}{c}.\n', noted], 'tex', TEX), NOTE));
});
