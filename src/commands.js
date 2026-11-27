// What the user can do with comments: add, edit, remove, toggle raw view.
// Each command reads the parsed comments from `commentField` and changes the
// document in a single transaction, so one undo reverts it.

import { Prec } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { isolateHistory } from '@codemirror/commands';
import { commentProblem, formatComment, commentFieldText } from './comments.js';
import { commentField, chipClick, setRaw } from './decorations.js';
import { openPopup } from './popup.js';
import { showBanner, clearBanner } from './api.js';

// The popup works on positions taken when it opened; they are void if the
// document changed underneath it (for example a reload from disk).
const DOCUMENT_CHANGED = 'The document changed while this box was open. Press Esc and try again.';

// Every comment change is one undo step of its own.
const ownUndoStep = () => isolateHistory.of('full');

let hintTimer;
function hint(message) {
  showBanner('hint', 'info', message);
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => clearBanner('hint'), 4000);
}

function popupAnchor(view, pos) {
  const coords = view.coordsAtPos(pos);
  if (!coords) throw new Error(`position ${pos} is not on screen`);
  return coords;
}

/** Replace a comment by its text alone. */
export function removeComment(view, comment) {
  const text = view.state.sliceDoc(comment.textFrom, comment.textTo);
  view.dispatch({
    changes: { from: comment.from, to: comment.to, insert: text },
    selection: { anchor: comment.from + text.length },
    userEvent: 'delete.comment',
    annotations: ownUndoStep(),
  });
}

/** Open the popup on an existing comment. Only the comment field is rewritten. */
export function editComment(view, comment) {
  const { settings } = view.state.field(commentField);
  openPopup({
    anchor: popupAnchor(view, comment.textTo),
    categories: settings.categories,
    tag: comment.tag,
    body: comment.body,
    onSubmit(tag, body) {
      if (!view.state.field(commentField).comments.includes(comment)) return DOCUMENT_CHANGED;
      const problem = commentProblem(comment.text.trim() || 'text', tag, body, settings.syntax);
      if (problem) return problem;
      view.dispatch({
        changes: { from: comment.commentFrom, to: comment.commentTo, insert: commentFieldText(tag, body) },
        userEvent: 'input.comment',
        annotations: ownUndoStep(),
      });
      return null;
    },
    onRemove: () => removeComment(view, comment),
    onClose: () => view.focus(),
  });
}

/** The range to comment on: the selection, or the word at the cursor, without edge whitespace. */
function targetRange(state) {
  const main = state.selection.main;
  const range = main.empty ? state.wordAt(main.head) : main;
  if (!range) return null;
  const text = state.sliceDoc(range.from, range.to);
  const from = range.from + (text.length - text.trimStart().length);
  const to = range.to - (text.length - text.trimEnd().length);
  return from < to ? { from, to } : null;
}

/** Comment on the selection, or edit the comment the cursor is in. */
export function commentCommand(view) {
  const { state } = view;
  const { comments, settings } = state.field(commentField);
  const main = state.selection.main;

  const around = comments.find((c) => main.from >= c.from && main.to <= c.to);
  if (around) {
    editComment(view, around);
    return true;
  }
  const range = targetRange(state);
  if (!range) {
    hint('Select the text to comment on first.');
    return true;
  }
  if (comments.some((c) => range.from < c.to && range.to > c.from)) {
    hint('The selection overlaps an existing comment. Comments cannot be nested.');
    return true;
  }

  const text = state.sliceDoc(range.from, range.to);
  openPopup({
    anchor: popupAnchor(view, range.to),
    categories: settings.categories,
    tag: settings.categories[0].tag,
    body: '',
    onSubmit(tag, body) {
      if (view.state.doc !== state.doc) return DOCUMENT_CHANGED;
      const problem = commentProblem(text, tag, body, settings.syntax);
      if (problem) return problem;
      const insert = formatComment(text, tag, body, settings.syntax);
      view.dispatch({
        changes: { from: range.from, to: range.to, insert },
        selection: { anchor: range.from + insert.length },
        userEvent: 'input.comment',
        annotations: ownUndoStep(),
      });
      return null;
    },
    onClose: () => view.focus(),
  });
  return true;
}

/** Remove the comment the cursor or selection is in. */
export function removeCommand(view) {
  const main = view.state.selection.main;
  const comment = view.state.field(commentField).comments.find((c) => main.from >= c.from && main.to <= c.to);
  if (comment) removeComment(view, comment);
  else hint('Put the cursor in a comment to remove it.');
  return true;
}

export function toggleRaw(view) {
  view.dispatch({ effects: setRaw.of(!view.state.field(commentField).raw) });
  return true;
}

// Next to a collapsed comment, Backspace and Delete would erase a hidden
// delimiter character. Step into the comment instead, which shows it raw.
function stepInside(view, forward) {
  const main = view.state.selection.main;
  const { comments, raw } = view.state.field(commentField);
  if (!main.empty || raw) return false;
  const comment = comments.find((c) => (forward ? c.from : c.to) === main.head);
  if (!comment) return false;
  view.dispatch({ selection: { anchor: forward ? comment.textFrom : comment.commentTo }, scrollIntoView: true });
  return true;
}

/** Editor extension: shortcuts from the config plus chip clicks. */
export function commentCommands(keys) {
  return [
    chipClick.of(editComment),
    Prec.high(keymap.of([
      { key: keys.comment, preventDefault: true, run: commentCommand },
      { key: keys.removeComment, preventDefault: true, run: removeCommand },
      { key: keys.toggleRaw, preventDefault: true, run: toggleRaw },
      { key: 'Backspace', run: (view) => stepInside(view, false) },
      { key: 'Delete', run: (view) => stepInside(view, true) },
    ])),
  ];
}
