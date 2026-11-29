// The source editor: CodeMirror set up for the type of the open file, in the
// theme of the page. What txted adds to it (comments, saving, the panes that
// follow it) comes in as extensions from main.js.

import { EditorView, basicSetup } from 'codemirror';
import { Compartment } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { markdown } from '@codemirror/lang-markdown';
import { StreamLanguage } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { editorTheme } from './editortheme.js';

// One entry per file type of text/filetypes.js.
const languages = {
  md: () => markdown(),
  tex: () => StreamLanguage.define(stex),
};

/**
 * @param {object} options
 * @param {HTMLElement} options.parent
 * @param {string} options.doc             the text to start with
 * @param {'md'|'tex'} options.type        file type, see text/filetypes.js
 * @param {'light'|'dark'} options.theme
 * @param {object[]} options.bindings      key bindings that win over CodeMirror's own (saving)
 * @param {object[]} options.extensions    CodeMirror extensions added after the editor's own
 * @returns {{view: EditorView, setTheme: (theme: 'light'|'dark') => void}}
 */
export function createEditor({ parent, doc, type, theme, bindings, extensions }) {
  if (!languages[type]) throw new Error(`no editor language for file type "${type}"`);
  const themeOf = new Compartment(); // lets the theme change without rebuilding the editor
  const view = new EditorView({
    parent,
    doc,
    extensions: [keymap.of(bindings), basicSetup, EditorView.lineWrapping, languages[type](), themeOf.of(editorTheme[theme]), ...extensions],
  });
  return { view, setTheme: (name) => view.dispatch({ effects: themeOf.reconfigure(editorTheme[name]) }) };
}
