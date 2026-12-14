import { test } from 'node:test';
import assert from 'node:assert/strict';
import { undo } from '@codemirror/commands';
import { setRaw } from '../src/state/decorations.js';
import {
  commentAtSelection, commentTarget, rangeTarget, addComment, changeComment, removeComment, declareSyntax, useSyntax, stepIntoComment, DOCUMENT_CHANGED,
} from '../src/state/edits.js';
import { commentField } from '../src/state/decorations.js';
import { editorState, fakeView, commentsOf, MD, TEX } from './helpers.js';

const text = (state) => state.doc.toString();
const rangeText = (state, target) => state.sliceDoc(target.range.from, target.range.to);

test('a selection becomes the text to comment on, without the spaces at its edges', () => {
  // Wrapping the spaces too would write "{{  word  [[..." and shift the highlight.
  const state = editorState('The‹ biased estimator  ›is used.');
  const target = commentTarget(state);
  assert.equal(rangeText(state, target), 'biased estimator');
  assert.deepEqual(Object.keys(target), ['range', 'doc']);
});

test('with nothing selected, the word under the cursor is the target', () => {
  const state = editorState('The bia¦sed estimator.');
  assert.equal(rangeText(state, commentTarget(state)), 'biased');
  assert.match(commentTarget(editorState('First line.\n¦\nThird line.')).hint, /Select the text to comment on first/);
  assert.match(commentTarget(editorState('word ‹   › word')).hint, /Select the text to comment on first/);
});

test('text chosen in the preview is a target by the same rules: a new comment, the comment it is in, or none', () => {
  // The preview hands over a range of the document. A range inside a comment must open it, not nest a second one.
  const state = editorState('Some words and {{ old text [[note]] }} here.');
  const at = (needle) => ({ from: text(state).indexOf(needle), to: text(state).indexOf(needle) + needle.length });
  const fresh = rangeTarget(state, at('Some words'));
  assert.deepEqual(fresh, { range: at('Some words'), doc: state.doc });
  assert.match(text(state.update(addComment(state, fresh, 'why').spec).state), /^\{\{ Some words \[\[why\]\] \}\} and/);
  assert.equal(rangeTarget(state, at('old')).edit.body, 'note');
  assert.equal(rangeTarget(state, at('{{ old text [[note]] }}')).edit.body, 'note');
  assert.match(rangeTarget(state, at('and {{ old text [[note]] }}')).hint, /overlaps an existing comment/);
  assert.match(rangeTarget(state, at('text [[note]] }} here')).hint, /overlaps an existing comment/);
});

test('inside an existing comment the target is that comment, to edit it', () => {
  for (const marked of ['a {{ te¦xt [[note]] }} b', 'a {{ ‹te›xt [[note]] }} b', 'a {{ text [[no¦te]] }} b', 'a {{ text [[note]] }}¦ b']) {
    const state = editorState(marked);
    assert.equal(commentTarget(state).edit, commentsOf(state)[0], marked);
    assert.equal(commentAtSelection(state), commentsOf(state)[0], marked);
  }
  assert.equal(commentAtSelection(editorState('a {{ text [[note]] }} ¦b')), undefined);
});

test('a selection that overlaps a comment without being inside it is refused', () => {
  // Wrapping it would nest comments, which the file format cannot express.
  for (const marked of ['‹a {{ te›xt [[note]] }} b', 'a {{ te‹xt [[note]] }} b›', '‹a {{ text [[note]] }} b›']) {
    assert.match(commentTarget(editorState(marked)).hint, /overlaps an existing comment/, marked);
  }
});

test('addComment wraps the text in the file type\'s syntax and leaves the cursor after it', () => {
  const md = editorState('The ‹biased estimator› is used.');
  const added = md.update(addComment(md, commentTarget(md), '  cite a source ').spec).state;
  assert.equal(text(added), 'The {{ biased estimator [[cite a source]] }} is used.');
  assert.equal(added.selection.main.head, 'The {{ biased estimator [[cite a source]] }}'.length);
  assert.deepEqual(commentsOf(added).map((c) => [c.text, c.body]), [['biased estimator', 'cite a source']]);

  const tex = editorState('We have $x = ‹\\frac{a}{b}›$.', TEX, 'tex', null, ['cmt']);
  const addedTex = tex.update(addComment(tex, commentTarget(tex), 'check').spec).state;
  assert.equal(text(addedTex), 'We have $x = \\cmt{\\frac{a}{b}}{check}$.');
});

test('addComment reports why a comment cannot be written, and changes nothing', () => {
  const state = editorState('see ‹[[wiki]] link› here');
  const target = commentTarget(state);
  assert.match(addComment(state, target, 'x').problem, /comment delimiter/);
  assert.match(addComment(state, target, '   ').problem, /Type a comment first/);
  assert.equal(addComment(state, target, 'x').spec, undefined);
  const tex = editorState('‹unbiased under $H_0›$', TEX);
  assert.match(addComment(tex, commentTarget(tex), 'x').problem, /inside \$\.\.\.\$ math/);
});

test('changeComment rewrites the comment only, keeping hand-written spacing', () => {
  const state = editorState('a ¦{{text  [[ old remark ]]}} b');
  const [comment] = commentsOf(state);
  const changed = state.update(changeComment(state, comment, ' new remark ').spec).state;
  assert.equal(text(changed), 'a {{text  [[new remark]]}} b');
  assert.match(changeComment(state, comment, '').problem, /Type a comment first/);
  assert.match(changeComment(state, comment, 'bad ]] }} text').problem, /comment delimiter/);
});

test('removing a comment leaves its text in place, cursor after it', () => {
  const state = editorState('a {{ kept text [[gone]] }} b¦');
  const removed = state.update(removeComment(state, commentsOf(state)[0]).spec).state;
  assert.equal(text(removed), 'a kept text b');
  assert.equal(removed.selection.main.head, 'a kept text'.length);
  assert.equal(commentsOf(removed).length, 0);
});

test('a comment change is its own undo step, even right after a keystroke', () => {
  // CodeMirror merges adjacent edits made within 500 ms; one undo must not
  // also revert what the user typed or deleted just before.
  const view = fakeView(editorState('ab {{ word [[note]] }} cd'));
  view.dispatch({ changes: { from: 2, to: 3 }, userEvent: 'delete.backward' }); // delete the space before the comment
  assert.equal(text(view.state), 'ab{{ word [[note]] }} cd');
  view.dispatch(removeComment(view.state, commentsOf(view.state)[0]).spec);
  assert.equal(text(view.state), 'abword cd');
  undo(view);
  assert.equal(text(view.state), 'ab{{ word [[note]] }} cd');

  const typing = fakeView(editorState('ab ¦word cd'));
  typing.dispatch({ changes: { from: 3, insert: 'X' }, userEvent: 'input.type' });
  typing.dispatch(addComment(typing.state, { range: { from: 4, to: 8 }, doc: typing.state.doc }, 'note').spec);
  assert.equal(text(typing.state), 'ab X{{ word [[note]] }} cd');
  undo(typing);
  assert.equal(text(typing.state), 'ab Xword cd');
});

test('a comment or target taken before the document changed is refused, not applied', () => {
  // The comment box stays open while the file is reloaded from disk; its
  // positions then point into different text. Applying them corrupted the
  // document ("Agent added" became "Agentded") before this check existed.
  const before = editorState('Keep {{ this text [[old note]] }} please, it matters a lot.¦');
  const stale = commentsOf(before)[0];
  const after = before.update({ changes: { from: 0, insert: 'Agent added a sentence. ' } }).state;
  assert.deepEqual(removeComment(after, stale), { problem: DOCUMENT_CHANGED });
  assert.deepEqual(changeComment(after, stale, 'new note'), { problem: DOCUMENT_CHANGED });

  const selecting = editorState('Some ‹plain words› here.');
  const target = commentTarget(selecting);
  const reloaded = selecting.update({ changes: { from: 0, insert: 'X' } }).state;
  assert.deepEqual(addComment(reloaded, target, 'note'), { problem: DOCUMENT_CHANGED });
  // Control: a selection change alone does not invalidate anything.
  const moved = before.update({ selection: { anchor: 0 } }).state;
  assert.ok(removeComment(moved, stale).spec);
});

// A machine where the delimiters were changed in Settings.
const ANGLE = { open: '<<', mid: ' || ', close: '>>', balanced: false };
const NOTE = { open: '\\note{', mid: '}{', close: '}', balanced: true };
const ANGLE_LINE = '<!-- txted comments: <<TEXT || COMMENT>> -->';
const NOTE_LINE = '% txted comments (matched braces): \\note{TEXT}{COMMENT}';
const add = (state, body = 'note') => state.update(addComment(state, commentTarget(state), body).spec).state;

test('the first comment in another syntax than the default also writes the line that says so, once', () => {
  // Without the line the file is unreadable on every machine but this one.
  const view = fakeView(editorState('# Title\n\nThe ‹estimator› is biased.', ANGLE));
  view.dispatch(addComment(view.state, commentTarget(view.state), 'cite').spec);
  assert.equal(text(view.state), `${ANGLE_LINE}\n# Title\n\nThe <<estimator || cite>> is biased.`);
  assert.equal(view.state.selection.main.head, text(view.state).indexOf(' is biased'), 'the cursor is after the comment, not where it was before the line was added');
  assert.equal(view.state.field(commentField).source, 'line');

  const second = view.state.update({ selection: { anchor: text(view.state).indexOf('biased') } }).state;
  assert.equal(text(add(second, 'really?')).split(ANGLE_LINE).length, 2, 'one line, however many comments');
  undo(view);
  assert.equal(text(view.state), '# Title\n\nThe estimator is biased.', 'comment and line are one undo step');

  const tex = add(editorState('% !TEX root = main.tex\n\\section{A}\nA ‹claim› here.', NOTE, 'tex', null, ['note']), 'cite');
  assert.equal(text(tex), `% !TEX root = main.tex\n${NOTE_LINE}\n\\section{A}\nA \\note{claim}{cite} here.`);
  const first = add(editorState('‹Word› first.', ANGLE));
  assert.equal(text(first), `${ANGLE_LINE}\n<<Word || note>> first.`, 'a comment at the very top comes after the line');
});

test('a file in the default syntax never gets a line', () => {
  assert.equal(text(add(editorState('The ‹estimator› is biased.'))), 'The {{ estimator [[note]] }} is biased.');
  assert.equal(text(add(editorState('A ‹claim› here.', TEX, 'tex', null, ['cmt']))), 'A \\cmt{claim}{note} here.');
});

test('new comments are written in the syntax of the file, not in the setting of the machine', () => {
  // Two syntaxes in one file: whichever is not read is lost.
  const theirs = add(editorState(`${ANGLE_LINE}\nOne <<comment || here>> and a ‹second›.`, MD));
  assert.equal(text(theirs), `${ANGLE_LINE}\nOne <<comment || here>> and a <<second || note>>.`);
  const standard = add(editorState('One {{ comment [[here]] }} and a ‹second›.', ANGLE));
  assert.equal(text(standard), 'One {{ comment [[here]] }} and a {{ second [[note]] }}.');
});

test('changing a comment of a file that should say its syntax and does not adds the line', () => {
  // Written by hand, or by an agent that did not write the line.
  const state = editorState('A ¦<<word || old>> here.', ANGLE);
  const changed = state.update(changeComment(state, commentsOf(state)[0], 'new').spec).state;
  assert.equal(text(changed), `${ANGLE_LINE}\nA <<word || new>> here.`);
});

test('removing the last comment of a file removes its syntax line with it', () => {
  // A paper whose comments are all resolved holds no trace of them.
  const view = fakeView(editorState(`${ANGLE_LINE}\n# T\n\nA <<first || one>> and a <<second || two>>.¦`, MD));
  view.dispatch(removeComment(view.state, commentsOf(view.state)[0]).spec);
  assert.equal(text(view.state), `${ANGLE_LINE}\n# T\n\nA first and a <<second || two>>.`);
  view.dispatch(removeComment(view.state, commentsOf(view.state)[0]).spec);
  assert.equal(text(view.state), '# T\n\nA first and a second.');
  assert.equal(view.state.selection.main.head, '# T\n\nA first and a second'.length);
  undo(view);
  assert.equal(text(view.state), `${ANGLE_LINE}\n# T\n\nA first and a <<second || two>>.`);
});

test('while the syntax line of a file cannot be read, no comment is written', () => {
  const state = editorState('<!-- txted comments: <<TEXT>> -->\nA ‹word› here.', MD);
  assert.match(addComment(state, commentTarget(state), 'x').problem, /Line 1 .*TEXT and COMMENT/);
});

test('declareSyntax: before the setting changes, a file with comments that no line explains gets its line', () => {
  const lineless = editorState('A ¦<<word || note>> here.', ANGLE);
  const kept = lineless.update(declareSyntax(lineless).spec).state;
  assert.equal(text(kept), `${ANGLE_LINE}\nA <<word || note>> here.`);
  // Nothing to protect: a line is there, the syntax is the default, or there is no comment.
  for (const state of [kept, editorState('A {{ word [[note]] }} here.', ANGLE), editorState('No comment.', ANGLE)]) {
    assert.equal(declareSyntax(state), null);
  }
});

test('useSyntax rewrites the comments of the file in another syntax, as one undo step', () => {
  const view = fakeView(editorState('A {{ first [[one]] }} and a {{ second [[two]] }}.¦'));
  view.dispatch({ changes: { from: 0, insert: 'X' }, userEvent: 'input.type' });
  view.dispatch(useSyntax(view.state, ANGLE).spec);
  assert.equal(text(view.state), `${ANGLE_LINE}\nXA <<first || one>> and a <<second || two>>.`);
  assert.deepEqual(commentsOf(view.state).map((c) => [c.text, c.body]), [['first', 'one'], ['second', 'two']]);
  assert.match(useSyntax(view.state, ANGLE).problem, /already written as <<TEXT \|\| COMMENT>>/);
  undo(view);
  assert.equal(text(view.state), 'XA {{ first [[one]] }} and a {{ second [[two]] }}.');

  const stuck = editorState('A {{ x || y [[one]] }}.¦');
  assert.match(useSyntax(stuck, ANGLE).problem, /line 1/);
});

test('in LaTeX the backslash of a command name is taken with the word', () => {
  // Word selection stops at the backslash. Wrapping "alpha" alone would write
  // $\\cmt{alpha}{...}$, which TeX reads as a line break followed by "cmt".
  for (const marked of ['We use $\\al¦pha$ here.', 'We use $\\‹alpha›$ here.']) {
    const state = editorState(marked, TEX, 'tex', null, ['cmt']);
    const added = state.update(addComment(state, commentTarget(state), 'which one').spec).state;
    assert.equal(text(added), 'We use $\\cmt{\\alpha}{which one}$ here.', marked);
  }
  // A word after an escaped backslash (a line break) is plain text and stays as selected.
  const lineBreak = editorState('first\\\\se¦cond', TEX);
  assert.equal(rangeText(lineBreak, commentTarget(lineBreak)), 'second');
  // Markdown has no such rule.
  const md = editorState('a path C:\\us¦ers');
  assert.equal(rangeText(md, commentTarget(md)), 'users');
});

test('Backspace and Delete next to a collapsed comment step inside it', () => {
  // The hidden delimiter next to the cursor must not be deleted blindly.
  const after = editorState('a {{ text [[note]] }}¦ b');
  assert.equal(stepIntoComment(after, false), 'a {{ text [[note'.length); // end of the comment
  assert.equal(stepIntoComment(after, true), null);
  const before = editorState('a ¦{{ text [[note]] }} b');
  assert.equal(stepIntoComment(before, true), 'a {{ '.length); // start of the text
  assert.equal(stepIntoComment(before, false), null);
});

test('keys act normally away from comments, in raw mode, or with a selection', () => {
  assert.equal(stepIntoComment(editorState('a {{ text [[note]] }} b¦'), false), null);
  const raw = editorState('a {{ text [[note]] }}¦ b').update({ effects: setRaw.of(true) }).state;
  assert.equal(stepIntoComment(raw, false), null);
  assert.equal(stepIntoComment(editorState('‹a {{ text [[note]] }}› b'), false), null);
});

test('in a paper, the first comment of a file is written as the other files of the paper write theirs', () => {
  // With the setting of this machine instead, a colleague's paper would hold a macro
  // its preamble does not define, and stop compiling for them.
  const theirs = add(editorState('% !TEX root = ../main.tex\n\\section{B}\nA ‹claim› here.', TEX, 'tex', NOTE, ['note']));
  assert.equal(text(theirs), '% !TEX root = ../main.tex\n% txted comments (matched braces): \\note{TEXT}{COMMENT}\n\\section{B}\nA \\note{claim}{note} here.');
  assert.equal(theirs.field(commentField).source, 'line', 'from now on the file says its syntax itself');
  // A paper in the default syntax, on a machine set otherwise: the default, and no line.
  assert.equal(text(add(editorState('A ‹claim› here.', NOTE, 'tex', TEX, ['cmt']))), 'A \\cmt{claim}{note} here.');
});

const CMT_DEFINED = '\\providecommand{\\cmt}[2]{#1}% txted: the paper builds with comments in it';
const NOTE_DEFINED = '\\providecommand{\\note}[2]{#1}% txted: the paper builds with comments in it';

test('a comment in a LaTeX file whose comment macro nothing defines also writes its definition, once', () => {
  // Without it the author's own build of the paper stops at the comment: "Undefined control sequence".
  const view = fakeView(editorState('% !TEX root = main.tex\n\\section{A}\nA ‹claim› here, and more.', TEX));
  view.dispatch(addComment(view.state, commentTarget(view.state), 'cite').spec);
  assert.equal(text(view.state), `% !TEX root = main.tex\n${CMT_DEFINED}\n\\section{A}\nA \\cmt{claim}{cite} here, and more.`);
  assert.equal(view.state.selection.main.head, text(view.state).indexOf(' here'), 'the cursor is after the comment');
  const second = view.state.update({ selection: { anchor: text(view.state).indexOf('more') } }).state;
  assert.equal(text(add(second)).split(CMT_DEFINED).length, 2, 'one line, however many comments');
  undo(view);
  assert.equal(text(view.state), '% !TEX root = main.tex\n\\section{A}\nA claim here, and more.', 'comment and definition are one undo step');

  // A file that is a document: after \begin{document}. A comment at the very top: after the line.
  assert.equal(text(add(editorState('\\documentclass{article}\n\\begin{document}\nA ‹claim› here.\n\\end{document}\n', TEX))),
    `\\documentclass{article}\n\\begin{document}\n${CMT_DEFINED}\nA \\cmt{claim}{note} here.\n\\end{document}\n`);
  assert.equal(text(add(editorState('‹Word› first.', TEX))), `${CMT_DEFINED}\n\\cmt{Word}{note} first.`);
  // With the line that says the syntax: that one first, it is a comment line of TeX.
  assert.equal(text(add(editorState('% !TEX root = main.tex\nA ‹claim› here.', NOTE))), `% !TEX root = main.tex\n${NOTE_LINE}\n${NOTE_DEFINED}\nA \\note{claim}{note} here.`);
});

test('no definition is written where the macro is defined already, or where there is none to define', () => {
  // A second definition in every chapter of a paper whose preamble has one would be noise in the authors' files.
  const hand = '\\newcommand{\\cmt}[2]{\\textbf{#1}}\nA ‹claim› here.';
  assert.equal(text(add(editorState(hand, TEX))), '\\newcommand{\\cmt}[2]{\\textbf{#1}}\nA \\cmt{claim}{note} here.');
  assert.equal(text(add(editorState('A ‹claim› here.', TEX, 'tex', null, ['cmt']))), 'A \\cmt{claim}{note} here.', 'another file of the paper defines it');
  assert.equal(text(add(editorState('A ‹claim› here.', ANGLE, 'tex'))), '% txted comments: <<TEXT || COMMENT>>\nA <<claim || note>> here.', 'delimiters that are no macro');
  assert.equal(text(add(editorState('A ‹claim› here.', MD))), 'A {{ claim [[note]] }} here.', 'Markdown has no macros');
  // Before the setting of the machine changes, a file says its syntax: that is all this step is for.
  const lineless = editorState('A ¦\\note{word}{old} here.', NOTE);
  assert.equal(text(lineless.update(declareSyntax(lineless).spec).state), `${NOTE_LINE}\nA \\note{word}{old} here.`);
});

test('changing a comment of a LaTeX file that has no definition adds it', () => {
  // A comment written by an agent, or before txted wrote definitions.
  const state = editorState('A ¦\\cmt{word}{old} here.', TEX);
  assert.equal(text(state.update(changeComment(state, commentsOf(state)[0], 'new').spec).state), `${CMT_DEFINED}\nA \\cmt{word}{new} here.`);
});

test('removing the last comment of a LaTeX file removes the definition txted wrote, and no other', () => {
  const view = fakeView(editorState(`\\begin{document}\n${CMT_DEFINED}\nA \\cmt{first}{one} and a \\cmt{second}{two}.¦`, TEX));
  view.dispatch(removeComment(view.state, commentsOf(view.state)[0]).spec);
  assert.equal(text(view.state), `\\begin{document}\n${CMT_DEFINED}\nA first and a \\cmt{second}{two}.`);
  view.dispatch(removeComment(view.state, commentsOf(view.state)[0]).spec);
  assert.equal(text(view.state), '\\begin{document}\nA first and a second.');
  undo(view);
  assert.equal(text(view.state), `\\begin{document}\n${CMT_DEFINED}\nA first and a \\cmt{second}{two}.`);
  // The author's own definition is not txted's to remove.
  const hand = editorState('\\providecommand{\\cmt}[2]{#1}\nA ¦\\cmt{word}{note}.', TEX);
  assert.equal(text(hand.update(removeComment(hand, commentsOf(hand)[0]).spec).state), '\\providecommand{\\cmt}[2]{#1}\nA word.');
});

test('useSyntax: the definition follows the comments into the other macro', () => {
  // Comments rewritten as \note{..}{..} under a line that still defined \cmt would not build.
  const state = editorState(`${CMT_DEFINED}\nA \\cmt{first}{one} and a \\cmt{second}{two}.¦`, TEX);
  assert.equal(text(state.update(useSyntax(state, NOTE).spec).state), `${NOTE_LINE}\n${NOTE_DEFINED}\nA \\note{first}{one} and a \\note{second}{two}.`);
  assert.equal(text(state.update(useSyntax(state, ANGLE).spec).state), '% txted comments: <<TEXT || COMMENT>>\nA <<first || one>> and a <<second || two>>.');
  const back = editorState(`${NOTE_LINE}\n${NOTE_DEFINED}\nA \\note{first}{one}.¦`, TEX);
  assert.equal(text(back.update(useSyntax(back, TEX).spec).state), `${CMT_DEFINED}\nA \\cmt{first}{one}.`, 'the syntax line goes, the definition changes');
});

test('a selection that runs over the place where the definition goes is refused, not half applied', () => {
  // The two changes would overlap: CodeMirror throws on that.
  const state = editorState('% a ‹remark\nSome› text.', TEX);
  assert.match(addComment(state, commentTarget(state), 'x').problem, /\\cmt gets defined/);
});
