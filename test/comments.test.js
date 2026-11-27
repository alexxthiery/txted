import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseComments, formatComment, commentProblem, compileSyntax } from '../src/comments.js';
import { fileType } from '../src/filetypes.js';

const MD = { open: '{{ ', mid: ' [[', close: ']] }}', balanced: false };
const TEX = { open: '\\cmt{', mid: '}{', close: '}', balanced: true };
const TAGS = ['fix', '?', 'note'];

// What a reader of the file sees: (commented text, tag, comment body).
const seen = (doc, syntax) => parseComments(doc, syntax, TAGS).map((c) => [c.text, c.tag, c.body]);

test('markdown: offsets delimit the whole comment, the text and the comment field', () => {
  // Guards against off-by-one errors around the delimiters, which would make
  // the editor hide or highlight the wrong characters.
  const doc = 'The estimator is {{ asymptotically unbiased [[fix: needs a proof]] }} under H0.';
  const [c, ...rest] = parseComments(doc, MD, TAGS);
  assert.equal(rest.length, 0);
  assert.equal(c.from, 17); // length of 'The estimator is '
  assert.equal(doc.slice(c.from, c.to), '{{ asymptotically unbiased [[fix: needs a proof]] }}');
  assert.equal(doc.slice(c.textFrom, c.textTo), 'asymptotically unbiased');
  assert.equal(doc.slice(c.commentFrom, c.commentTo), 'fix: needs a proof');
  assert.deepEqual([c.text, c.tag, c.body], ['asymptotically unbiased', 'fix', 'needs a proof']);
});

test('markdown: whitespace around delimiters is optional', () => {
  // Hand-written comments rarely match the configured spacing exactly.
  assert.deepEqual(seen('a {{text[[note:x]]}} b', MD), [['text', 'note', 'x']]);
  assert.deepEqual(seen('a {{   two words   [[ ?: why ]]   }} b', MD), [['two words', '?', 'why']]);
});

test('markdown: untagged and unknown-tag comments keep their full body', () => {
  // A dropped or mangled body would hide what the user wrote from the agent.
  assert.deepEqual(seen('{{ a b [[just a remark]] }}', MD), [['a b', null, 'just a remark']]);
  assert.deepEqual(seen('{{ a b [[todo: later]] }}', MD), [['a b', null, 'todo: later']]);
});

test('markdown: text and comment may span lines', () => {
  const doc = 'x\n{{ line one\nline two [[fix: first\nsecond]] }}\ny';
  assert.deepEqual(seen(doc, MD), [['line one\nline two', 'fix', 'first\nsecond']]);
});

test('markdown: braces that are not comments are skipped, later comments still found', () => {
  // A stray "{{ ... }}" (templating, math) must not swallow the next real comment.
  const doc = 'x {{ jinja }} y {{ real [[fix: z]] }} and {{ second one [[note: w]] }}';
  assert.deepEqual(seen(doc, MD), [['real', 'fix', 'z'], ['second one', 'note', 'w']]);
});

test('markdown: unterminated comments are not reported', () => {
  assert.deepEqual(seen('{{ a [[b', MD), []);
  assert.deepEqual(seen('{{ a', MD), []);
  assert.deepEqual(seen('plain text with ]] }} only', MD), []);
});

test('markdown: agrees with the /rewrite regex on text that parser accepts', () => {
  // Independent reference: the pattern of ~/.claude/lib/text_rewrite.py,
  // so files commented here stay readable by the /rewrite skill.
  const reference = /\{\{(?!#)((?:(?!\[\[)(?!\}\}).)+?)\[\[(.+?)\]\]\s*\}\}/gs;
  const doc = [
    'Intro {{ first claim [[fix: tighten]] }} then {{ jinja }} noise.',
    '{{ multi',
    'line [[?: is this',
    'true]] }} and {{compact[[note:x]]}} end {{ open only [[ never closed',
  ].join('\n');
  const expected = [...doc.matchAll(reference)].map((m) => [m[1].trim(), m[2].trim()]);
  const actual = parseComments(doc, MD).map((c) => [c.text.trim(), c.body]);
  assert.equal(expected.length, 3);
  assert.deepEqual(actual, expected);
});

test('latex: nested braces in the commented text', () => {
  // The naive "first }{ ends the text" rule would cut \frac{a}{b} in half.
  const doc = 'A \\cmt{\\frac{a}{\\sqrt{b}}}{fix: check sign} B';
  const [c] = parseComments(doc, TEX, TAGS);
  assert.equal(doc.slice(c.from, c.to), '\\cmt{\\frac{a}{\\sqrt{b}}}{fix: check sign}');
  assert.deepEqual([c.text, c.tag, c.body], ['\\frac{a}{\\sqrt{b}}', 'fix', 'check sign']);
});

test('latex: escaped braces do not count as grouping', () => {
  assert.deepEqual(seen('\\cmt{the set \\{1,2\\}}{note: ok}', TEX), [['the set \\{1,2\\}', 'note', 'ok']]);
  assert.deepEqual(seen('\\cmt{a}{fix: use \\emph{b} here}', TEX), [['a', 'fix', 'use \\emph{b} here']]);
});

test('latex: adjacent comments and a one-argument \\cmt', () => {
  assert.deepEqual(seen('\\cmt{a}{?: one}\\cmt{b c}{note: two}', TEX), [['a', '?', 'one'], ['b c', 'note', 'two']]);
  // \cmt{alone} has no second group, so it is not a comment; the later one is.
  assert.deepEqual(seen('\\cmt{alone} text {x} \\cmt{y}{fix: z}', TEX), [['y', 'fix', 'z']]);
  assert.deepEqual(seen('\\cmt{never closed {', TEX), []);
});

test('each syntax ignores the other one', () => {
  const doc = '{{ md [[fix: a]] }} \\cmt{tex}{fix: b}';
  assert.deepEqual(seen(doc, MD), [['md', 'fix', 'a']]);
  assert.deepEqual(seen(doc, TEX), [['tex', 'fix', 'b']]);
});

test('delimiters are configurable', () => {
  const custom = { open: '<<', mid: '||', close: '>>', balanced: false };
  assert.deepEqual(seen('see <<this part||fix: reword>> now', custom), [['this part', 'fix', 'reword']]);
});

test('format then parse returns the same text, tag and body', () => {
  // The editor writes with formatComment and reads with parseComments;
  // any asymmetry would corrupt comments on the next load.
  const cases = [
    [MD, 'asymptotically unbiased', 'fix', 'needs a proof'],
    [MD, 'math $\\frac{a}{b}$ here', '?', 'is this [right]?'],
    [MD, 'two\nlines', 'note', 'line 1\nline 2'],
    [MD, 'no body', 'fix', ''],
    [TEX, '\\frac{a}{\\sqrt{b}}', 'fix', 'check \\emph{sign}'],
    [TEX, 'set \\{x\\}', 'note', '50\\% sure'],
    [TEX, 'plain words', '?', 'why not $x^{2}$'],
  ];
  for (const [syntax, text, tag, body] of cases) {
    const doc = 'before ' + formatComment(text, tag, body, syntax) + ' after';
    assert.deepEqual(seen(doc, syntax), [[text, tag, body.trim()]], JSON.stringify([text, body]));
  }
});

test('formatComment writes the documented syntax', () => {
  assert.equal(formatComment('some text', 'fix', 'tighten', MD), '{{ some text [[fix: tighten]] }}');
  assert.equal(formatComment('some text', 'fix', 'tighten', TEX), '\\cmt{some text}{fix: tighten}');
  assert.equal(formatComment('some text', 'note', '', MD), '{{ some text [[note:]] }}');
});

test('comments that would not parse back are refused with a reason', () => {
  const refused = [
    [MD, 'a [[link]] b', 'fix', 'x', /comment delimiter/],
    [MD, 'text', 'fix', 'bad ]] }} body', /comment delimiter/],
    [TEX, 'open { brace', 'fix', 'x', /unbalanced braces/],
    [TEX, 'text', 'fix', 'close } brace', /unbalanced braces/],
    [TEX, 'text', 'fix', '50% sure', /\\% instead of %/],
    [TEX, 'unbiased under $H_0', 'fix', 'x', /inside \$\.\.\.\$ math/],
    [TEX, '$a$ and $b', 'fix', 'x', /inside \$\.\.\.\$ math/],
    [MD, '   ', 'fix', 'x', /Select some text/],
    [MD, ' padded ', 'fix', 'x', /start or end with whitespace/],
  ];
  for (const [syntax, text, tag, body, reason] of refused) {
    assert.match(commentProblem(text, tag, body, syntax), reason);
    assert.throws(() => formatComment(text, tag, body, syntax), reason);
  }
  // Controls: the same shapes without the defect are accepted.
  assert.equal(commentProblem('a [link] b', 'fix', 'x', MD), null);
  assert.equal(commentProblem('closed {brace}', 'fix', '50\\% sure', TEX), null);
  assert.equal(commentProblem('text', 'fix', '50% sure', MD), null);
  assert.equal(commentProblem('under $H_0$ costs \\$5', 'fix', 'x', TEX), null);
  assert.equal(commentProblem('half of $x', 'fix', 'x', MD), null);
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
