import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseComments, listComments, formatComment, commentProblem, compileSyntax } from '../src/text/comments.js';
import { fileType } from '../src/text/filetypes.js';
import { MD, TEX } from './helpers.js';

// What a reader of the file sees: (commented text, comment).
const seen = (doc, syntax) => parseComments(doc, syntax).map((c) => [c.text, c.body]);

test('markdown: offsets delimit the whole comment, the text and the comment field', () => {
  // Guards against off-by-one errors around the delimiters, which would make
  // the editor hide or highlight the wrong characters.
  const doc = 'The estimator is {{ asymptotically unbiased [[needs a proof]] }} under H0.';
  const [c, ...rest] = parseComments(doc, MD);
  assert.equal(rest.length, 0);
  assert.equal(c.from, 17); // length of 'The estimator is '
  assert.equal(doc.slice(c.from, c.to), '{{ asymptotically unbiased [[needs a proof]] }}');
  assert.equal(doc.slice(c.textFrom, c.textTo), 'asymptotically unbiased');
  assert.equal(doc.slice(c.commentFrom, c.commentTo), 'needs a proof');
  assert.deepEqual([c.text, c.body], ['asymptotically unbiased', 'needs a proof']);
});

test('markdown: whitespace around delimiters is optional and not part of the comment', () => {
  // Hand-written comments rarely match the configured spacing exactly.
  assert.deepEqual(seen('a {{text[[x]]}} b', MD), [['text', 'x']]);
  assert.deepEqual(seen('a {{   two words   [[  why: because ]]   }} b', MD), [['two words', 'why: because']]);
});

test('markdown: text and comment may span lines', () => {
  const doc = 'x\n{{ line one\nline two [[first\nsecond]] }}\ny';
  assert.deepEqual(seen(doc, MD), [['line one\nline two', 'first\nsecond']]);
});

test('markdown: braces that are not comments are skipped, later comments still found', () => {
  // A stray "{{ ... }}" (templating, math) must not swallow the next real comment.
  const doc = 'x {{ jinja }} y {{ real [[z]] }} and {{ second one [[w]] }}';
  assert.deepEqual(seen(doc, MD), [['real', 'z'], ['second one', 'w']]);
});

test('markdown: a stray "{{" followed by unrelated "[[...]]" does not swallow a later comment', () => {
  // Math such as e^{{-x}} followed by a wiki link looked like "open ... mid";
  // the search for the close then ran on and consumed the next real comment.
  const doc = '$e^{{-x}}$ and see [[Some Note]] for details.\n\nLater {{ real text [[fix this]] }}.';
  assert.deepEqual(seen(doc, MD), [['real text', 'fix this']]);
  // The same shape many times must still give every real comment (and not take seconds).
  const many = 'x $e^{{-x}}$ see [[Note]] here. {{ keep [[me]] }}\n'.repeat(500);
  assert.equal(seen(many, MD).length, 500);
});

test('markdown: a comment cannot contain the opening delimiter', () => {
  assert.match(commentProblem('text', 'use {{ braces }} here', MD), /comment delimiter/);
  assert.equal(commentProblem('text', 'use { braces } here', MD), null);
});

test('markdown: unterminated comments are not reported', () => {
  assert.deepEqual(seen('{{ a [[b', MD), []);
  assert.deepEqual(seen('{{ a', MD), []);
  assert.deepEqual(seen('plain text with ]] }} only', MD), []);
});

test('markdown: agrees with a one-pattern reader on the text that such a reader accepts', () => {
  // Independent reference: the regular expression a simple tool uses to read this
  // syntax, so that files commented here stay readable without txted's parser.
  const reference = /\{\{(?!#)((?:(?!\[\[)(?!\}\}).)+?)\[\[(.+?)\]\]\s*\}\}/gs;
  const doc = [
    'Intro {{ first claim [[tighten]] }} then {{ jinja }} noise.',
    '{{ multi',
    'line [[is this',
    'true?]] }} and {{compact[[x]]}} end {{ open only [[ never closed',
  ].join('\n');
  const expected = [...doc.matchAll(reference)].map((m) => [m[1].trim(), m[2].trim()]);
  assert.equal(expected.length, 3);
  assert.deepEqual(seen(doc, MD), expected);
});

test('latex: nested braces in the commented text', () => {
  // The naive "first }{ ends the text" rule would cut \frac{a}{b} in half.
  const doc = 'A \\cmt{\\frac{a}{\\sqrt{b}}}{check sign} B';
  const [c] = parseComments(doc, TEX);
  assert.equal(doc.slice(c.from, c.to), '\\cmt{\\frac{a}{\\sqrt{b}}}{check sign}');
  assert.deepEqual([c.text, c.body], ['\\frac{a}{\\sqrt{b}}', 'check sign']);
});

test('latex: escaped braces do not count as grouping', () => {
  assert.deepEqual(seen('\\cmt{the set \\{1,2\\}}{ok}', TEX), [['the set \\{1,2\\}', 'ok']]);
  assert.deepEqual(seen('\\cmt{a}{use \\emph{b} here}', TEX), [['a', 'use \\emph{b} here']]);
});

test('latex: adjacent comments and a one-argument \\cmt', () => {
  assert.deepEqual(seen('\\cmt{a}{one}\\cmt{b c}{two}', TEX), [['a', 'one'], ['b c', 'two']]);
  // \cmt{alone} has no second group, so it is not a comment; the later one is.
  assert.deepEqual(seen('\\cmt{alone} text {x} \\cmt{y}{z}', TEX), [['y', 'z']]);
  assert.deepEqual(seen('\\cmt{never closed {', TEX), []);
});

test('latex: spaces and line breaks before an argument brace are allowed, as in TeX', () => {
  // A hard-wrap or a formatter can put the comment group on the next line.
  assert.deepEqual(seen('\\cmt{a} {b}', TEX), [['a', 'b']]);
  assert.deepEqual(seen('x \\cmt{long text}\n  {the comment} y', TEX), [['long text', 'the comment']]);
  assert.deepEqual(seen('\\cmt {a}{b}', TEX), [['a', 'b']]);
  // Still not comments: another macro name, or something between the groups.
  assert.deepEqual(seen('\\cmtx{a}{b} \\cmt{a}x{b}', TEX), []);
});

test('each syntax ignores the other one', () => {
  const doc = '{{ md [[a]] }} \\cmt{tex}{b}';
  assert.deepEqual(seen(doc, MD), [['md', 'a']]);
  assert.deepEqual(seen(doc, TEX), [['tex', 'b']]);
});

test('delimiters are configurable', () => {
  const custom = { open: '<<', mid: '||', close: '>>', balanced: false };
  assert.deepEqual(seen('see <<this part||reword>> now', custom), [['this part', 'reword']]);
});

test('format then parse returns the same text and comment', () => {
  // The editor writes with formatComment and reads with parseComments;
  // any asymmetry would corrupt comments on the next load.
  const cases = [
    [MD, 'asymptotically unbiased', 'needs a proof'],
    [MD, 'math $\\frac{a}{b}$ here', 'is this [right]?'],
    [MD, 'two\nlines', 'line 1\nline 2'],
    [TEX, '\\frac{a}{\\sqrt{b}}', 'check \\emph{sign}'],
    [TEX, 'set \\{x\\}', '50\\% sure'],
    [TEX, 'plain words', 'why not $x^{2}$'],
  ];
  for (const [syntax, text, body] of cases) {
    const doc = 'before ' + formatComment(text, `  ${body}  `, syntax) + ' after';
    assert.deepEqual(seen(doc, syntax), [[text, body]], JSON.stringify([text, body]));
  }
});

test('formatComment writes the documented syntax', () => {
  assert.equal(formatComment('some text', 'tighten', MD), '{{ some text [[tighten]] }}');
  assert.equal(formatComment('some text', 'tighten', TEX), '\\cmt{some text}{tighten}');
});

test('comments that would not parse back are refused with a reason', () => {
  const refused = [
    [MD, 'a [[link]] b', 'x', /comment delimiter/],
    [MD, 'text', 'bad ]] }} body', /comment delimiter/],
    [TEX, 'open { brace', 'x', /unbalanced braces/],
    [TEX, 'text', 'close } brace', /unbalanced braces/],
    [TEX, 'text', '50% sure', /\\% instead of %/],
    [TEX, 'unbiased under $H_0', 'x', /inside \$\.\.\.\$ math/],
    [TEX, '$a$ and $b', 'x', /inside \$\.\.\.\$ math/],
    [MD, '   ', 'x', /Select some text/],
    [MD, ' padded ', 'x', /start or end with whitespace/],
    [MD, 'text', '   ', /Type a comment first/],
    [TEX, 'text', '', /Type a comment first/],
  ];
  for (const [syntax, text, body, reason] of refused) {
    assert.match(commentProblem(text, body, syntax), reason);
    assert.throws(() => formatComment(text, body, syntax), reason);
  }
  // Controls: the same shapes without the defect are accepted.
  assert.equal(commentProblem('a [link] b', 'x', MD), null);
  assert.equal(commentProblem('closed {brace}', '50\\% sure', TEX), null);
  assert.equal(commentProblem('text', '50% sure', MD), null);
  assert.equal(commentProblem('under $H_0$ costs \\$5', 'x', TEX), null);
  assert.equal(commentProblem('half of $x', 'x', MD), null);
});

test('listComments gives the 1-based line where each commented text starts', () => {
  // This is what "txted comments" prints for agents; a line off by one sends them to the wrong place.
  const doc = 'line 1\nline 2 {{ first [[a]] }}\n\n{{ spans\ntwo lines [[b]] }} and {{ same line [[c]] }}\n';
  assert.deepEqual(listComments(doc, MD), [
    { line: 2, text: 'first', comment: 'a' },
    { line: 4, text: 'spans\ntwo lines', comment: 'b' },
    { line: 5, text: 'same line', comment: 'c' },
  ]);
  assert.deepEqual(listComments('{{ top [[x]] }}', MD), [{ line: 1, text: 'top', comment: 'x' }]);
  assert.deepEqual(listComments('nothing here\n', MD), []);
});

test('a malformed syntax is rejected, naming the field', () => {
  assert.throws(() => compileSyntax({ ...MD, open: '  ' }), /"open" must be a non-empty string/);
  assert.throws(() => compileSyntax({ ...MD, mid: undefined }), /"mid" must be a non-empty string/);
  assert.throws(() => compileSyntax({ ...MD, close: 3 }), /"close" must be a non-empty string/);
  assert.throws(() => compileSyntax({ ...MD, balanced: 'yes' }), /"balanced" must be true or false/);
  assert.throws(() => parseComments('x', null), /must be an object/);
});

test('file type follows the extension, defaulting to markdown', () => {
  assert.equal(fileType('/a/b/paper.TEX'), 'tex');
  assert.equal(fileType('/a/refs.bib'), 'tex');
  assert.equal(fileType('/a/notes.md'), 'md');
  assert.equal(fileType('/a/chapter.tex.md'), 'md');
  assert.equal(fileType('/a.tex/README'), 'md');
});
