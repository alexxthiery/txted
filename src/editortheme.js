// How the source editor looks in each theme: the syntax colors of each, and
// for the dark one the few editor colors that do not come from the page's CSS
// variables. Both sets are quiet on purpose: marks (#, *, backticks) recede,
// headings are bold and not underlined as CodeMirror's own style has them.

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
  { tag: tags.link, color: '#8fb4ff' },
  { tag: tags.url, color: '#8fb4ff', textDecoration: 'underline' },
  { tag: [tags.keyword, tags.tagName], color: '#d2a8ff' },
  { tag: [tags.atom, tags.number, tags.bool, tags.escape], color: '#ffa657' },
  { tag: [tags.string, tags.monospace], color: '#a5d6a7' },
  { tag: [tags.meta, tags.processingInstruction, tags.contentSeparator], color: '#7d8590' },
  { tag: tags.comment, color: '#8b949e', fontStyle: 'italic' },
  { tag: tags.invalid, color: '#ff7b72' },
]);

const lightSyntax = HighlightStyle.define([
  { tag: tags.heading, fontWeight: 'bold' },
  { tag: tags.strong, fontWeight: 'bold' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.link, color: '#2f4fc4' },
  { tag: tags.url, color: '#2f4fc4', textDecoration: 'underline' },
  { tag: [tags.keyword, tags.tagName], color: '#7a3e9d' },
  { tag: [tags.atom, tags.number, tags.bool, tags.escape], color: '#a8510b' },
  { tag: [tags.string, tags.monospace], color: '#2c6e49' },
  { tag: [tags.meta, tags.processingInstruction, tags.contentSeparator], color: '#8a8f98' },
  { tag: tags.comment, color: '#8a8f98', fontStyle: 'italic' },
  { tag: tags.invalid, color: '#c92a2a' },
]);

/** Editor extensions per theme name. */
export const editorTheme = {
  light: [syntaxHighlighting(lightSyntax)],
  dark: [darkEditor, syntaxHighlighting(darkSyntax)],
};
