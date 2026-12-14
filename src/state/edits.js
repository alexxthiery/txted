// Comment edits as pure functions of the editor state: which comment or text
// a command applies to, and the document change to make. No DOM, no popup,
// so all of it runs in unit tests. commands.js turns these into user actions.
//
// addComment, changeComment, removeComment and useSyntax return {spec} (a
// transaction to dispatch) or {problem} (a message for the user); they never
// throw for user input and never return a change that would corrupt the document.
//
// Comments are written in the syntax of the file (commentField.syntax). A file
// in another syntax than the default gets the line that says so with its first
// comment, and loses it with its last: both in the same undo step.
// So does a LaTeX file whose comment macro nothing defines get the line that
// defines it (../text/commentmacro.js): the paper builds with the comment in it.

import { isolateHistory } from '@codemirror/commands';
import { commentProblem, formatComment } from '../text/comments.js';
import { needsLine, lineInsertion, lineRemoval, conversion, syntaxExample, sameSyntax } from '../text/filesyntax.js';
import { macroName, needsDefinition, definitionInsertion, definitionRemoval, definitionConversion } from '../text/commentmacro.js';
import { commentField } from './decorations.js';

// A target or comment was taken from an earlier document (for example the
// file was reloaded from disk while the comment box was open): its positions
// no longer mean anything.
export const DOCUMENT_CHANGED = 'The document changed in the meantime. Close this box and try again.';

// Every comment change is one undo step of its own, never merged with typing.
const ownUndoStep = () => isolateHistory.of('full');

const isCurrent = (state, comment) => state.field(commentField).comments.includes(comment);

/** The change that makes the file say its syntax, when it has to and does not: none or one. */
function declaration(state) {
  const file = state.field(commentField);
  return needsLine(file, file.settings.type) ? [lineInsertion(state.doc.toString(), file.settings.type, file.syntax)] : [];
}

/**
 * The change that makes a LaTeX file define its comment macro, when nothing does, for an edit of `range`:
 * {changes} with none or one, or {problem} when the line would land inside the range.
 */
function definition(state, range) {
  const file = state.field(commentField);
  if (file.settings.type !== 'tex') return { changes: [] };
  const text = state.doc.toString();
  if (!needsDefinition(text, file.syntax, file.settings.defined)) return { changes: [] };
  const name = macroName(file.syntax);
  const change = definitionInsertion(text, name);
  if (change.from > range.from && change.from < range.to) {
    return { problem: `The selection runs over the place where \\${name} gets defined (the top of the file, or \\begin{document}). Select text below it.` };
  }
  return { changes: [change] };
}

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
  if (state.field(commentField).syntax.balanced) {
    // LaTeX: a word right after a backslash is a command name (\alpha). Word
    // selection leaves the backslash out; wrapping "alpha" alone would write
    // \\cmt{alpha}..., which TeX reads as a line break. Take the backslash too.
    let slashes = 0;
    while (from - slashes > 0 && state.sliceDoc(from - slashes - 1, from - slashes) === '\\') slashes++;
    if (slashes % 2 === 1) from--;
  }
  return { from, to };
}

/** A new comment on `range`: {range, doc}, or {hint} when a comment is in the way. */
function newComment(state, range) {
  const overlaps = state.field(commentField).comments.some((c) => range.from < c.to && range.to > c.from);
  if (overlaps) return { hint: 'The selection overlaps an existing comment. Comments cannot be nested.' };
  return { range, doc: state.doc };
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
  return newComment(state, range);
}

/**
 * The same for text chosen elsewhere than in the editor (in the preview): `range` of the document, without
 * white space at its ends.
 */
export function rangeTarget(state, range) {
  const edit = state.field(commentField).comments.find((c) => range.from >= c.from && range.to <= c.to);
  return edit ? { edit } : newComment(state, range);
}

/**
 * Wrap the text of `target` (from commentTarget) in a new comment.
 * @returns {{problem: string}|{spec: object}}
 */
export function addComment(state, target, body) {
  if (state.doc !== target.doc) return { problem: DOCUMENT_CHANGED };
  const { from, to } = target.range;
  const { syntax, problem: unreadable } = state.field(commentField);
  if (unreadable) return { problem: unreadable }; // which syntax to write in is not known
  const text = state.sliceDoc(from, to);
  const problem = commentProblem(text, body, syntax);
  if (problem) return { problem };
  const defined = definition(state, { from, to });
  if (defined.problem) return defined;
  const changes = state.changes([...declaration(state), ...defined.changes, { from, to, insert: formatComment(text, body, syntax) }]);
  return {
    spec: {
      changes,
      selection: { anchor: changes.mapPos(to, 1) },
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
  const { syntax } = state.field(commentField);
  // Only the new comment needs checking; hand-written text may have spaces at its edges.
  const problem = commentProblem(comment.text.trim() || 'text', body, syntax);
  if (problem) return { problem };
  const defined = definition(state, { from: comment.commentFrom, to: comment.commentTo });
  if (defined.problem) return defined;
  return {
    spec: {
      changes: [...declaration(state), ...defined.changes, { from: comment.commentFrom, to: comment.commentTo, insert: body.trim() }],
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
  const { comments, line, syntax } = state.field(commentField);
  // A file without comments has no syntax to say, and no macro to define.
  const lineGoes = comments.length === 1 && line ? [lineRemoval(state.doc.toString(), line)] : [];
  const definitionGoes = comments.length === 1 ? definitionRemoval(state.doc.toString(), syntax).filter((gone) => gone.to <= comment.from || gone.from >= comment.to) : [];
  const changes = state.changes([...lineGoes, ...definitionGoes, { from: comment.from, to: comment.to, insert: text }]);
  return {
    spec: {
      changes,
      selection: { anchor: changes.mapPos(comment.to, 1) },
      userEvent: 'delete.comment',
      annotations: ownUndoStep(),
    },
  };
}

/**
 * The change that makes the file say its syntax, when it has comments in another
 * syntax than the default and no line: asked before the setting of this machine
 * changes, after which nothing else would tell how they are written.
 * @returns {{spec: object}|null} null when nothing is needed
 */
export function declareSyntax(state) {
  const changes = state.field(commentField).comments.length ? declaration(state) : [];
  return changes.length ? { spec: { changes, userEvent: 'input.comment', annotations: ownUndoStep() } } : null;
}

/**
 * Rewrite every comment of the file in `target`, and its syntax line with them.
 * @param {import('../text/comments.js').Syntax} target
 * @returns {{problem: string}|{spec: object}}
 */
export function useSyntax(state, target) {
  const file = state.field(commentField);
  if (file.problem) return { problem: file.problem };
  if (sameSyntax(file.syntax, target)) return { problem: `This file is already written as ${syntaxExample(target)}.` };
  const result = conversion(state.doc.toString(), file.settings.type, file, target);
  if (result.problem) return result;
  if (result.changes.length === 0) return { problem: 'This file has no comments to rewrite.' };
  const defined = file.settings.type === 'tex' ? definitionConversion(state.doc.toString(), file.syntax, target, file.settings.defined) : [];
  return { spec: { changes: [...result.changes, ...defined], userEvent: 'input.comment', annotations: ownUndoStep() } };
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
