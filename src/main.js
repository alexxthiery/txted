// Page entry: loads the document named in ?path=, builds the editor, the
// toolbar and the side panels, and wires them together.
// Saving and disk changes live in disk.js; comments in decorations.js and commands.js.

import './style.css';
import { EditorView, basicSetup } from 'codemirror';
import { keymap } from '@codemirror/view';
import { markdown } from '@codemirror/lang-markdown';
import { StreamLanguage } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { api } from './api.js';
import { showError } from './banners.js';
import { el } from './dom.js';
import { commentExtension, commentField, setSettings } from './decorations.js';
import { commentCommands, commentCommand, toggleRaw } from './commands.js';
import { createDiskSync } from './disk.js';
import { createPanels } from './panels.js';

// One entry per file type of filetypes.js.
const languages = {
  md: () => markdown(),
  tex: () => StreamLanguage.define(stex),
};

function toolbarButton(label, title, run) {
  const button = el('button', {
    textContent: label,
    title,
    onclick: run,
    // mousedown would move the focus out of the editor and drop its selection
    onmousedown: (event) => event.preventDefault(),
  });
  document.getElementById('toolbar-buttons').append(button);
  return button;
}

async function start() {
  const filePath = new URLSearchParams(location.search).get('path');
  if (!filePath) throw new Error('No file given. Open files from a terminal with: txted <file>');

  const [configResponse, loaded] = await Promise.all([
    api('GET', '/api/config'),
    api('GET', '/api/file', { path: filePath }),
  ]);
  let config = configResponse.config; // replaced when the settings panel saves
  if (!languages[loaded.type]) throw new Error(`no editor language for file type "${loaded.type}"`);

  /** Comment syntax for this file's type and comment color, from the current config. */
  const commentSettings = () => ({ syntax: config.syntax[loaded.type], color: config.color });

  toolbarButton('Save', 'Write the text to this file (Mod-s)', () => disk.save());
  toolbarButton('Save as', 'Write the text to another file and continue there (Mod-Shift-s)', () => disk.saveAs());
  toolbarButton('Comment', `Comment on the selection (${config.keys.comment})`, () => commentCommand(view));
  const rawButton = toolbarButton('Raw', `Show comments exactly as written in the file (${config.keys.toggleRaw})`, () => toggleRaw(view));

  const view = new EditorView({
    parent: document.getElementById('editor'),
    doc: loaded.content,
    extensions: [
      keymap.of([
        { key: 'Mod-s', preventDefault: true, run: () => { disk.save(); return true; } },
        { key: 'Mod-Shift-s', preventDefault: true, run: () => { disk.saveAs(); return true; } },
      ]),
      basicSetup,
      EditorView.lineWrapping,
      languages[loaded.type](),
      commentExtension(commentSettings()),
      commentCommands(config.keys),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) showState();
        const before = update.startState.field(commentField);
        const after = update.state.field(commentField);
        rawButton.classList.toggle('active', after.raw);
        if (after.comments !== before.comments || after.settings !== before.settings) panels.refresh('comments');
      }),
    ],
  });

  const disk = createDiskSync({
    view,
    loaded,
    onChange() {
      showState();
      panels.refresh('history');
    },
  });
  const { file } = disk;
  const name = file.path.slice(file.path.lastIndexOf('/') + 1);

  /** File name, folder and saved / modified state in the toolbar and the tab title. */
  function showState() {
    const dirty = disk.isDirty();
    document.title = `${dirty ? '* ' : ''}${name} - txted`;
    document.getElementById('file-name').textContent = name;
    document.getElementById('file-path').textContent = file.path.slice(0, file.path.lastIndexOf('/') + 1);
    const state = document.getElementById('file-state');
    state.textContent = dirty ? 'Modified' : file.baseMtimeMs === null ? 'New file' : 'Saved';
    state.classList.toggle('dirty', dirty);
  }

  const panels = createPanels({
    view,
    file,
    getConfig: () => config,
    setConfig(saved) {
      config = saved;
      view.dispatch({ effects: setSettings.of(commentSettings()) });
    },
    replaceText: disk.replaceText,
  });
  const panelButtons = [
    ['comments', 'Comments', 'List the comments of this file'],
    ['history', 'History', 'Earlier versions of this file'],
    ['settings', 'Settings', 'Comment syntax and color'],
  ].map(([panel, label, title]) => [panel, toolbarButton(label, title, () => {
    panels.toggle(panel);
    for (const [other, button] of panelButtons) button.classList.toggle('active', panels.current() === other);
  })]);

  showState();
  disk.watch();
  view.focus();

  // For debugging from the browser console.
  window.txted = {
    view, file, save: disk.save, reload: disk.reload,
    config: () => config,
    comments: () => view.state.field(commentField).comments,
  };
}

window.addEventListener('error', (event) => showError(`Unexpected error: ${event.message}`));
window.addEventListener('unhandledrejection', (event) => showError(`Unexpected error: ${event.reason?.message ?? event.reason}`));

start().catch((error) => showError(error.message));
