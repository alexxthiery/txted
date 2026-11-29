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

test('new settings change the delimiters in use and the color', () => {
  const state = editorState('¦a {{ text [[note]] }} and <<other||remark>>');
  const style = (s) => s.facet(EditorView.editorAttributes).map((a) => a.style).join(';');
  assert.deepEqual(commentsOf(state).map((c) => c.text), ['text']);
  assert.match(style(state), /--cmt: #d9a400/);

  const custom = { syntax: { open: '<<', mid: '||', close: '>>', balanced: false }, color: '#0088cc' };
  const changed = state.update({ effects: setSettings.of(custom) }).state;
  assert.deepEqual(commentsOf(changed).map((c) => [c.text, c.body]), [['other', 'remark']]);
  assert.match(style(changed), /--cmt: #0088cc/);
});

test('latex comments are drawn the same way', () => {
  // 'x \cmt{\frac{a}{b}}{sign} y': macro 2..25 (5 + 11 + 2 + 4 + 1 characters), text 7..18.
  assert.deepEqual(drawn(editorState('¦x \\cmt{\\frac{a}{b}}{sign} y', TEX)), [[2, 7, 'hidden'], [7, 18, 'cm-cmt-text'], [18, 25, 'chip:sign']]);
  assert.equal(commentsOf(editorState('¦{{ md [[here]] }}', TEX)).length, 0);
  assert.equal(commentsOf(editorState('¦{{ md [[here]] }}', MD)).length, 1);
});
