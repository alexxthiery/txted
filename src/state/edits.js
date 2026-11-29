// Comment edits as pure functions of the editor state: which comment or text
// a command applies to, and the document change to make. No DOM, no popup,
// so all of it runs in unit tests. commands.js turns these into user actions.
//
// addComment, changeComment and removeComment return {spec} (a transaction to
// dispatch) or {problem} (a message for the user); they never throw for user
// input and never return a change that would corrupt the document.

import { isolateHistory } from '@codemirror/commands';
import { commentProblem, formatComment } from '../text/comments.js';
import { commentField } from './decorations.js';

// A target or comment was taken from an earlier document (for example the
// file was reloaded from disk while the comment box was open): its positions
// no longer mean anything.
export const DOCUMENT_CHANGED = 'The document changed in the meantime. Close this box and try again.';

// Every comment change is one undo step of its own, never merged with typing.
const ownUndoStep = () => isolateHistory.of('full');

const isCurrent = (state, comment) => state.field(commentField).comments.includes(comment);

/** The comment that contains the whole main selection (or the cursor), if any. */
export function commentAtSelection(state) {
  const main = state.selection.main;
  return state.field(commentField).comments.find((c) => main.from >= c.from && main.to <= c.to);
}

/** The selection, or the word at the cursor, without whitespace at its edges; null if empty. */
function selectedRange(state) {
  const main = state.selection.main;
  const range = main.empty ? state.wordAt(main.head) : main;
  if (!range) return null;
  const text = state.sliceDoc(range.from, range.to);
  let from = range.from + (text.length - text.trimStart().length);
  const to = range.to - (text.length - text.trimEnd().length);
  if (from >= to) return null;
  if (state.field(commentField).settings.syntax.balanced) {
    // LaTeX: a word right after a backslash is a command name (\alpha). Word
    // selection leaves the backslash out; wrapping "alpha" alone would write
    // \\cmt{alpha}..., which TeX reads as a line break. Take the backslash too.
    let slashes = 0;
    while (from - slashes > 0 && state.sliceDoc(from - slashes - 1, from - slashes) === '\\') slashes++;
    if (slashes % 2 === 1) from--;
  }
  return { from, to };
}

/**
 * What "comment" means for the current selection. Exactly one of:
 *   {edit: comment}           the selection is inside an existing comment
 *   {range: {from, to}, doc}  text to put a new comment on, in document `doc`
 *   {hint: string}            nothing to comment on, with the reason
 */
export function commentTarget(state) {
  const edit = commentAtSelection(state);
  if (edit) return { edit };
  const range = selectedRange(state);
  if (!range) return { hint: 'Select the text to comment on first.' };
  const overlaps = state.field(commentField).comments.some((c) => range.from < c.to && range.to > c.from);
  if (overlaps) return { hint: 'The selection overlaps an existing comment. Comments cannot be nested.' };
  return { range, doc: state.doc };
}

/**
 * Wrap the text of `target` (from commentTarget) in a new comment.
 * @returns {{problem: string}|{spec: object}}
 */
export function addComment(state, target, body) {
  if (state.doc !== target.doc) return { problem: DOCUMENT_CHANGED };
  const { from, to } = target.range;
  const { syntax } = state.field(commentField).settings;
  const text = state.sliceDoc(from, to);
  const problem = commentProblem(text, body, syntax);
  if (problem) return { problem };
  const insert = formatComment(text, body, syntax);
  return {
    spec: {
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      userEvent: 'input.comment',
      annotations: ownUndoStep(),
    },
  };
}

/**
 * Replace the comment of an existing comment; its text and delimiters are left as written.
 * @returns {{problem: string}|{spec: object}}
 */
export function changeComment(state, comment, body) {
  if (!isCurrent(state, comment)) return { problem: DOCUMENT_CHANGED };
  const { syntax } = state.field(commentField).settings;
  // Only the new comment needs checking; hand-written text may have spaces at its edges.
  const problem = commentProblem(comment.text.trim() || 'text', body, syntax);
  if (problem) return { problem };
  return {
    spec: {
      changes: { from: comment.commentFrom, to: comment.commentTo, insert: body.trim() },
      userEvent: 'input.comment',
      annotations: ownUndoStep(),
    },
  };
}

/**
 * Replace a comment by its text alone.
 * @returns {{problem: string}|{spec: object}}
 */
export function removeComment(state, comment) {
  if (!isCurrent(state, comment)) return { problem: DOCUMENT_CHANGED };
  const text = state.sliceDoc(comment.textFrom, comment.textTo);
  return {
    spec: {
      changes: { from: comment.from, to: comment.to, insert: text },
      selection: { anchor: comment.from + text.length },
      userEvent: 'delete.comment',
      annotations: ownUndoStep(),
    },
  };
}

/**
 * Next to a collapsed comment, Backspace (forward: false) and Delete
 * (forward: true) would erase a hidden delimiter character. Returns the
 * cursor position inside the comment to move to instead, which shows it raw;
 * null when the key should act normally.
 */
export function stepIntoComment(state, forward) {
  const main = state.selection.main;
  const { comments, raw } = state.field(commentField);
  if (!main.empty || raw) return null;
  const comment = comments.find((c) => (forward ? c.from : c.to) === main.head);
  if (!comment) return null;
  return forward ? comment.textFrom : comment.commentTo;
}
