// How comments look in the editor.
// One StateField holds the parsed comments of the document and the
// decorations drawn for them. Other modules read `commentField` to find
// comments; nothing else parses the document.
//
// Clean view: delimiters hidden, commented text highlighted, comment shown as
// a chip. A comment is shown raw (exact file text, colored) when raw mode is
// on or when the cursor or the selection is inside it.

import { StateField, StateEffect, Facet, RangeSetBuilder } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
import { parseComments } from '../text/comments.js';

/** @typedef {{syntax: import('../text/comments.js').Syntax, color: string}} Settings */

/** Replace the comment settings (delimiters, color) of an editor. */
export const setSettings = StateEffect.define();
/** Turn raw mode on or off. */
export const setRaw = StateEffect.define();
/** Callbacks `(view, comment) => void` run when a chip is clicked. */
export const chipClick = Facet.define();

class Chip extends WidgetType {
  constructor(body) {
    super();
    this.body = body;
  }

  eq(other) {
    return other.body === this.body;
  }

  toDOM(view) {
    const chip = document.createElement('span');
    chip.className = 'cm-cmt-chip';
    chip.title = 'Click to edit this comment';
    chip.textContent = this.body;
    chip.addEventListener('mousedown', (event) => {
      event.preventDefault(); // keep the editor selection where it is
      // The chip replaces the range that starts where the commented text ends.
      const textTo = view.posAtDOM(chip);
      const comment = view.state.field(commentField).comments.find((c) => c.textTo === textTo);
      if (!comment) throw new Error(`no comment found for the chip at position ${textTo}`);
      for (const callback of view.state.facet(chipClick)) callback(view, comment);
    });
    return chip;
  }

  ignoreEvent() {
    return true; // the chip handles its own clicks
  }
}

const hidden = Decoration.replace({});
const delimiterMark = Decoration.mark({ class: 'cm-cmt-delim' });
const textMark = Decoration.mark({ class: 'cm-cmt-text' });
const bodyMark = Decoration.mark({ class: 'cm-cmt-body' });

/** Shown raw: cursor strictly inside, or a selection overlapping the comment. */
function isRevealed(comment, selection) {
  return selection.ranges.some((range) =>
    range.empty
      ? range.head > comment.from && range.head < comment.to
      : range.from < comment.to && range.to > comment.from);
}

function decorate(state, { raw, comments }) {
  const builder = new RangeSetBuilder();
  const add = (from, to, decoration) => { if (from < to) builder.add(from, to, decoration); };
  for (const c of comments) {
    if (raw || isRevealed(c, state.selection)) {
      add(c.from, c.textFrom, delimiterMark);
      add(c.textFrom, c.textTo, textMark);
      add(c.textTo, c.commentFrom, delimiterMark);
      add(c.commentFrom, c.commentTo, bodyMark);
      add(c.commentTo, c.to, delimiterMark);
    } else {
      add(c.from, c.textFrom, hidden);
      add(c.textFrom, c.textTo, textMark);
      builder.add(c.textTo, c.to, Decoration.replace({ widget: new Chip(c.body) }));
    }
  }
  return builder.finish();
}

/** Parsed comments and their decorations: {settings, raw, comments, decorations}. */
export const commentField = StateField.define({
  create() {
    throw new Error('commentField needs settings: add commentExtension(settings) to the editor');
  },
  update(value, transaction) {
    let { settings, raw, comments } = value;
    for (const effect of transaction.effects) {
      if (effect.is(setSettings)) settings = effect.value;
      if (effect.is(setRaw)) raw = effect.value;
    }
    const reparse = transaction.docChanged || settings !== value.settings;
    if (!reparse && raw === value.raw && !transaction.selection) return value;
    if (reparse) comments = parseComments(transaction.state.doc.toString(), settings.syntax);
    const next = { settings, raw, comments };
    return { ...next, decorations: decorate(transaction.state, next) };
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => value.decorations),
    // The comment color reaches the stylesheet as the CSS variable --cmt.
    EditorView.editorAttributes.from(field, (value) => ({ style: `--cmt: ${value.settings.color}` })),
  ],
});

/** Editor extension that draws comments. @param {Settings} settings */
export function commentExtension(settings) {
  return commentField.init((state) => {
    const value = { settings, raw: false, comments: parseComments(state.doc.toString(), settings.syntax) };
    return { ...value, decorations: decorate(state, value) };
  });
}
