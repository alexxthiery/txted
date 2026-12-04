import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EditorView } from '@codemirror/view';
import { commentField, setRaw, setSettings } from '../src/state/decorations.js';
import { editorState, commentsOf, MD, TEX } from './helpers.js';

// What is drawn, as [from, to, kind]: 'hidden', 'chip:<comment>', or a CSS class.
function drawn(state) {
  const out = [];
  state.field(commentField).decorations.between(0, state.doc.length, (from, to, decoration) => {
    const { widget } = decoration.spec;
    out.push([from, to, widget ? `chip:${widget.body}` : decoration.point ? 'hidden' : decoration.spec.class]);
  });
  return out;
}
const CLEAN = [[2, 5, 'hidden'], [5, 9, 'cm-cmt-text'], [9, 21, 'chip:note']];
const RAW = [[2, 5, 'cm-cmt-delim'], [5, 9, 'cm-cmt-text'], [9, 12, 'cm-cmt-delim'], [12, 16, 'cm-cmt-body'], [16, 21, 'cm-cmt-delim']];

test('clean view: delimiters hidden, text highlighted, comment shown as a chip', () => {
  // 'a {{ text [[note]] }} b': the comment spans 2..21.
  assert.deepEqual(drawn(editorState('¦a {{ text [[note]] }} b')), CLEAN);
});

test('a comment is shown raw only while the cursor is strictly inside it', () => {
  // At the edges it must stay collapsed, or typing next to a comment would flicker it open.
  assert.deepEqual(drawn(editorState('a {{ te¦xt [[note]] }} b')), RAW);
  assert.deepEqual(drawn(editorState('a {{¦ text [[note]] }} b')), RAW);
  assert.deepEqual(drawn(editorState('a ¦{{ text [[note]] }} b')), CLEAN);
  assert.deepEqual(drawn(editorState('a {{ text [[note]] }}¦ b')), CLEAN);
});

test('a selection reveals the comments it overlaps and no others', () => {
  assert.deepEqual(drawn(editorState('‹a {{ te›xt [[note]] }} b')), RAW);
  assert.deepEqual(drawn(editorState('‹a ›{{ text [[note]] }} b')), CLEAN); // ends exactly where the comment starts
  const two = drawn(editorState('{{ one [[first]] }} and {{ t¦wo [[second]] }}'));
  assert.deepEqual(two.slice(0, 3).map((d) => d[2]), ['hidden', 'cm-cmt-text', 'chip:first']);
  assert.ok(two.slice(3).every((d) => d[2].startsWith('cm-cmt-')), JSON.stringify(two));
});

test('raw mode shows every comment as written, and can be switched off again', () => {
  const clean = editorState('¦a {{ text [[note]] }} b');
  const raw = clean.update({ effects: setRaw.of(true) }).state;
  assert.equal(raw.field(commentField).raw, true);
  assert.deepEqual(drawn(raw), RAW);
  assert.deepEqual(drawn(raw.update({ effects: setRaw.of(false) }).state), CLEAN);
});

test('comments are parsed again after an edit, and only then', () => {
  // The comment list panel refreshes when the `comments` array is replaced.
  const before = editorState('¦a {{ text [[note]] } b'); // closing delimiter incomplete
  assert.equal(commentsOf(before).length, 0);
  const moved = before.update({ selection: { anchor: 3 } }).state;
  assert.equal(commentsOf(moved), commentsOf(before));
  const fixed = moved.update({ changes: { from: 20, insert: '}' } }).state;
  assert.deepEqual(commentsOf(fixed).map((c) => [c.text, c.body]), [['text', 'note']]);
});

const ANGLE = { open: '<<', mid: '||', close: '>>', balanced: false };

test('new settings change the color, and the delimiters of a file that has no comments yet', () => {
  const custom = { syntax: ANGLE, color: '#0088cc', type: 'md' };
  const style = (s) => s.facet(EditorView.editorAttributes).map((a) => a.style).join(';');
  const fresh = editorState('¦only <<other||remark>> here');
  assert.deepEqual([commentsOf(fresh).length, style(fresh).includes('--cmt: #d9a400')], [0, true]);
  const changed = fresh.update({ effects: setSettings.of(custom) }).state;
  assert.deepEqual(commentsOf(changed).map((c) => [c.text, c.body]), [['other', 'remark']]);
  assert.match(style(changed), /--cmt: #0088cc/);
  assert.deepEqual([changed.field(commentField).source, changed.field(commentField).syntax], ['setting', ANGLE]);
});

test('a file that has comments keeps its syntax when the settings change', () => {
  // Changing the delimiters in Settings used to turn every existing comment into plain text.
  const state = editorState('¦a {{ text [[note]] }} and <<other||remark>>');
  const changed = state.update({ effects: setSettings.of({ syntax: ANGLE, color: '#0088cc', type: 'md' }) }).state;
  assert.deepEqual(commentsOf(changed).map((c) => [c.text, c.body]), [['text', 'note']]);
  assert.equal(changed.field(commentField).source, 'default');
  assert.equal(changed.field(commentField).syntax, state.field(commentField).syntax, 'the same syntax is the same object');
});

test('the field says which syntax the file is read with, and follows its syntax line as it is typed', () => {
  const state = editorState('¦<!-- txted comments: <<TEXT||COMMENT>> -->\na <<text||note>> b');
  const field = state.field(commentField);
  assert.deepEqual([field.source, field.syntax, field.problem], ['line', ANGLE, null]);
  assert.equal(state.sliceDoc(field.line.from, field.line.to), '<!-- txted comments: <<TEXT||COMMENT>> -->');
  assert.deepEqual(commentsOf(state).map((c) => [c.text, c.body]), [['text', 'note']], 'the example in the line is not a comment');

  const broken = state.update({ changes: { from: 21, to: 23 } }).state.field(commentField); // "<<" removed
  assert.match(broken.problem, /Line 1 .*before TEXT/);
  assert.deepEqual([broken.source, broken.line, broken.comments], ['setting', null, []]);
});

test('latex comments are drawn the same way', () => {
  // 'x \cmt{\frac{a}{b}}{sign} y': macro 2..25 (5 + 11 + 2 + 4 + 1 characters), text 7..18.
  assert.deepEqual(drawn(editorState('¦x \\cmt{\\frac{a}{b}}{sign} y', TEX)), [[2, 7, 'hidden'], [7, 18, 'cm-cmt-text'], [18, 25, 'chip:sign']]);
  assert.equal(commentsOf(editorState('¦{{ md [[here]] }}', TEX)).length, 0);
  assert.equal(commentsOf(editorState('¦{{ md [[here]] }}', MD)).length, 1);
});
