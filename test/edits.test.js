import { test } from 'node:test';
import assert from 'node:assert/strict';
import { undo } from '@codemirror/commands';
import { setRaw } from '../src/state/decorations.js';
import {
  commentAtSelection, commentTarget, addComment, changeComment, removeComment, stepIntoComment, DOCUMENT_CHANGED,
} from '../src/state/edits.js';
import { editorState, fakeView, commentsOf, TEX } from './helpers.js';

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

  const tex = editorState('We have $x = ‹\\frac{a}{b}›$.', TEX);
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

test('in LaTeX the backslash of a command name is taken with the word', () => {
  // Word selection stops at the backslash. Wrapping "alpha" alone would write
  // $\\cmt{alpha}{...}$, which TeX reads as a line break followed by "cmt".
  for (const marked of ['We use $\\al¦pha$ here.', 'We use $\\‹alpha›$ here.']) {
    const state = editorState(marked, TEX);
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
