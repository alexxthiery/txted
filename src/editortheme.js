// How the source editor looks in each theme. The light theme is CodeMirror's
// own; the dark one sets the few colors that do not come from the page's CSS
// variables, and a set of syntax colors readable on a dark background.

import { EditorView } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';

const darkEditor = EditorView.theme({
  '&': { color: 'var(--text)' },
  '.cm-content': { caretColor: 'var(--text)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--text)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: '#3b4664' },
  '.cm-panels': { backgroundColor: 'var(--surface)', color: 'var(--text)' }, // the search bar
  '.cm-searchMatch': { backgroundColor: '#6b5a1c' },
  '.cm-tooltip': { backgroundColor: 'var(--control)', color: 'var(--text)', border: '1px solid var(--border)' },
}, { dark: true });

const darkSyntax = HighlightStyle.define([
  { tag: tags.heading, fontWeight: 'bold', color: '#e8e6e1' },
  { tag: tags.strong, fontWeight: 'bold' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: [tags.link, tags.url], color: '#8fb4ff', textDecoration: 'underline' },
  { tag: [tags.keyword, tags.tagName], color: '#d2a8ff' },
  { tag: [tags.atom, tags.number, tags.bool], color: '#ffa657' },
  { tag: [tags.string, tags.monospace], color: '#a5d6a7' },
  { tag: [tags.meta, tags.processingInstruction, tags.contentSeparator], color: '#79c0ff' },
  { tag: tags.comment, color: '#8b949e', fontStyle: 'italic' },
  { tag: tags.invalid, color: '#ff7b72' },
]);

/** Editor extensions per theme name. */
export const editorTheme = {
  light: [],
  dark: [darkEditor, syntaxHighlighting(darkSyntax)],
};
