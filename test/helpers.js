// Shared test helpers.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EditorState } from '@codemirror/state';
import { history } from '@codemirror/commands';
import { commentExtension, commentField } from '../src/state/decorations.js';

/** A temporary directory removed when the test ends. */
export function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'txted-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export const MD = { open: '{{ ', mid: ' [[', close: ']] }}', balanced: false };
export const TEX = { open: '\\cmt{', mid: '}{', close: '}', balanced: true };

/**
 * Editor state from marked text: "¦" is the cursor, "‹...›" the selection.
 * Example: editorState('The ‹estimator› is biased.')
 * `syntax` is the setting of the machine, `type` the file type, `paper` the syntax of the paper the file is in,
 * `defined` the commands that the other files of that paper define.
 */
export function editorState(marked, syntax = MD, type = syntax.balanced ? 'tex' : 'md', paper = null, defined = []) {
  const cursor = marked.indexOf('¦');
  const start = marked.indexOf('‹');
  const doc = marked.replace(/[¦‹›]/g, '');
  let selection = { anchor: 0 };
  if (cursor !== -1) selection = { anchor: cursor };
  if (start !== -1) selection = { anchor: start, head: marked.indexOf('›') - 1 };
  return EditorState.create({
    doc,
    selection,
    extensions: [commentExtension({ syntax, color: '#d9a400', type, paper, defined }), history()],
  });
}

/** Stand-in for an EditorView: holds a state and applies what is dispatched to it. */
export function fakeView(state) {
  const view = {
    state,
    // An arrow function: CodeMirror commands call dispatch detached from the view.
    dispatch: (specOrTransaction) => {
      const transaction = specOrTransaction.state ? specOrTransaction : view.state.update(specOrTransaction);
      view.state = transaction.state;
    },
  };
  return view;
}

export const commentsOf = (state) => state.field(commentField).comments;
