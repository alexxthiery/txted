// What the user can do with comments: add, edit, remove, toggle raw view; and opening find and replace.
// This file is the user-facing shell: popup, hints, keys, mouse. The decisions
// and the document changes themselves are the pure functions of edits.js.

import { Prec } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { commentField, chipClick, setRaw } from '../state/decorations.js';
import {
  commentAtSelection, commentTarget, rangeTarget, addComment, changeComment, removeComment, useSyntax, stepIntoComment,
} from '../state/edits.js';
import { openPopup } from './popup.js';
import { showBanner, clearBanner } from './banners.js';

let hintTimer;
function hint(message) {
  showBanner('hint', 'info', message);
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => clearBanner('hint'), 4000);
}

/** Where to show the popup for document position `pos`. */
function popupAnchor(view, pos) {
  const coords = view.coordsAtPos(pos);
  if (coords) return coords;
  // The position is scrolled out of view (for example the end of a long
  // selection): show the popup near the top of the editor instead.
  const { left, top } = view.dom.getBoundingClientRect();
  return { left: left + 60, top: top + 20, bottom: top + 20 };
}

/** Dispatch the result of an edits.js function; returns the problem to show, or null. */
function apply(view, result) {
  if (result.problem) return result.problem;
  view.dispatch(result.spec);
  return null;
}

/** Replace a comment by its text alone. */
export function removeCommentFrom(view, comment) {
  const problem = apply(view, removeComment(view.state, comment));
  if (problem) hint(problem);
}

/** Rewrite every comment of the file in `syntax`; returns the problem to show, or null when done. */
export const rewriteComments = (view, syntax) => apply(view, useSyntax(view.state, syntax));

/** Open the popup on an existing comment, at `anchor` (by default where the comment is in the editor). */
export function editComment(view, comment, anchor = popupAnchor(view, comment.textTo)) {
  openPopup({
    anchor,
    body: comment.body,
    onSubmit: (body) => apply(view, changeComment(view.state, comment, body)),
    onRemove: () => removeCommentFrom(view, comment),
    onClose: () => view.focus(),
  });
}

/** Comment on the selection, or edit the comment the cursor is in. */
export function commentCommand(view) {
  const target = commentTarget(view.state);
  if (target.hint) hint(target.hint);
  else if (target.edit) editComment(view, target.edit);
  else {
    openPopup({
      anchor: popupAnchor(view, target.range.to),
      body: '',
      onSubmit: (body) => apply(view, addComment(view.state, target, body)),
      onClose: () => view.focus(),
    });
  }
  return true;
}

/**
 * Comment on text chosen in the preview.
 * @param {EditorView} view
 * @param {{problem: string} | {range: {from: number, to: number}, anchor: object, done: () => void}} chosen
 *   what the previewer made of the selection: why it cannot be commented on, or the text of the document it stands
 *   for, where to show the box, and what to call when the box is gone
 */
export function commentOnChosen(view, chosen) {
  if (chosen.problem) return hint(chosen.problem);
  const target = rangeTarget(view.state, chosen.range);
  if (!target.range) chosen.done();
  if (target.hint) return hint(target.hint);
  if (target.edit) return editComment(view, target.edit, chosen.anchor);
  return openPopup({
    anchor: chosen.anchor,
    body: '',
    onSubmit: (body) => apply(view, addComment(view.state, target, body)),
    onClose: () => { chosen.done(); view.focus(); },
  });
}

/** Remove the comment the cursor or selection is in. */
function removeCommand(view) {
  const comment = commentAtSelection(view.state);
  if (comment) removeCommentFrom(view, comment);
  else hint('Put the cursor in a comment to remove it.');
  return true;
}

/**
 * Open the editor's own find and replace bar, as its key does. The command is
 * looked up by that key: it lives in a CodeMirror package txted does not import by name.
 */
export function findAndReplace(view) {
  const binding = view.state.facet(keymap).flat().find((entry) => entry.key === 'Mod-f');
  if (!binding) throw new Error('the editor has no command bound to Mod-f (find and replace)');
  return binding.run(view);
}

export function toggleRaw(view) {
  view.dispatch({ effects: setRaw.of(!view.state.field(commentField).raw) });
  return true;
}

// Backspace / Delete next to a collapsed comment: step inside instead of deleting.
function stepInside(view, forward) {
  const anchor = stepIntoComment(view.state, forward);
  if (anchor === null) return false;
  view.dispatch({ selection: { anchor }, scrollIntoView: true });
  return true;
}

// Right-click on the selected text opens the comment box. Anywhere else the
// browser's own menu (copy, paste, spelling) is left alone.
function commentOnRightClick(event, view) {
  const main = view.state.selection.main;
  const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
  if (main.empty || pos === null || pos < main.from || pos > main.to) return false;
  event.preventDefault();
  return commentCommand(view);
}

/**
 * Editor extension: shortcuts from the config, chip clicks, right-click on a selection.
 * @param {object} keys
 * @param {() => boolean} inPreview  comments on what is selected in the preview; false when nothing is. The comment
 *   key runs it in the scope "preview": for a key pressed while the editor does not have the focus (see main.js).
 */
export function commentCommands(keys, inPreview) {
  return [
    chipClick.of((view, comment) => editComment(view, comment)),
    EditorView.domEventHandlers({ contextmenu: commentOnRightClick }),
    Prec.high(keymap.of([
      { key: keys.comment, scope: 'preview', preventDefault: true, run: inPreview },
      { key: keys.comment, preventDefault: true, run: commentCommand },
      { key: keys.removeComment, preventDefault: true, run: removeCommand },
      { key: keys.toggleRaw, preventDefault: true, run: toggleRaw },
      { key: 'Backspace', run: (view) => stepInside(view, false) },
      { key: 'Delete', run: (view) => stepInside(view, true) },
    ])),
  ];
}
