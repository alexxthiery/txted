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
import { parseComments } from './comments.js';

/** @typedef {{syntax: import('./comments.js').Syntax, categories: {tag: string, color: string}[]}} Settings */

export const UNTAGGED_COLOR = '#8a8f98';

/** Replace the comment settings (delimiters, categories) of an editor. */
export const setSettings = StateEffect.define();
/** Turn raw mode on or off. */
export const setRaw = StateEffect.define();
/** Callbacks `(view, comment) => void` run when a chip is clicked. */
export const chipClick = Facet.define();

export function colorOf(tag, categories) {
  return categories.find((category) => category.tag === tag)?.color ?? UNTAGGED_COLOR;
}

class Chip extends WidgetType {
  constructor(tag, body, color) {
    super();
    Object.assign(this, { tag, body, color });
  }

  eq(other) {
    return other.tag === this.tag && other.body === this.body && other.color === this.color;
  }

  toDOM(view) {
    const chip = document.createElement('span');
    chip.className = 'cm-cmt-chip';
    chip.style.setProperty('--cmt', this.color);
    chip.title = 'Click to edit this comment';
    if (this.tag) {
      const tag = document.createElement('b');
      tag.textContent = this.tag;
      chip.append(tag);
    }
    chip.append(this.body);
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

const delimiterMark = Decoration.mark({ class: 'cm-cmt-delim' });
const hidden = Decoration.replace({});

/** Shown raw: cursor strictly inside, or a selection overlapping the comment. */
function isRevealed(comment, selection) {
  return selection.ranges.some((range) =>
    range.empty
      ? range.head > comment.from && range.head < comment.to
      : range.from < comment.to && range.to > comment.from);
}

function decorate(state, { settings, raw, comments }) {
  const builder = new RangeSetBuilder();
  const add = (from, to, decoration) => { if (from < to) builder.add(from, to, decoration); };
  for (const c of comments) {
    const color = colorOf(c.tag, settings.categories);
    const colored = (name) => Decoration.mark({ class: name, attributes: { style: `--cmt: ${color}` } });
    if (raw || isRevealed(c, state.selection)) {
      add(c.from, c.textFrom, delimiterMark);
      add(c.textFrom, c.textTo, colored('cm-cmt-text'));
      add(c.textTo, c.commentFrom, delimiterMark);
      add(c.commentFrom, c.commentTo, colored('cm-cmt-body'));
      add(c.commentTo, c.to, delimiterMark);
    } else {
      add(c.from, c.textFrom, hidden);
      add(c.textFrom, c.textTo, colored('cm-cmt-text'));
      builder.add(c.textTo, c.to, Decoration.replace({ widget: new Chip(c.tag, c.body, color) }));
    }
  }
  return builder.finish();
}

function parse(state, settings) {
  return parseComments(state.doc.toString(), settings.syntax, settings.categories.map((c) => c.tag));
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
    if (reparse) comments = parse(transaction.state, settings);
    const next = { settings, raw, comments };
    return { ...next, decorations: decorate(transaction.state, next) };
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

/** Editor extension that draws comments. @param {Settings} settings */
export function commentExtension(settings) {
  return commentField.init((state) => {
    const value = { settings, raw: false, comments: parse(state, settings) };
    return { ...value, decorations: decorate(state, value) };
  });
}
