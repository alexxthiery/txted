// Editor page: loads the document named in ?path=, sets up CodeMirror,
// saves on Mod-s, and follows changes made to the file on disk.

import './style.css';
import { EditorView, basicSetup } from 'codemirror';
import { keymap } from '@codemirror/view';
import { isolateHistory } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { StreamLanguage } from '@codemirror/language';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { api, showBanner, clearBanner, showError } from './api.js';
import { commentExtension, commentField, setSettings } from './decorations.js';
import { commentCommands, commentCommand, toggleRaw } from './commands.js';
import { createPanels } from './panels.js';

const POLL_MS = 1000;

const languages = {
  md: () => markdown(),
  tex: () => StreamLanguage.define(stex),
};

/** Replace the document by `text`, changing only the part that differs, so the
 *  cursor, the scroll position and the undo history stay meaningful. */
function replaceDocument(view, text) {
  const old = view.state.doc.toString();
  let start = 0;
  const limit = Math.min(old.length, text.length);
  while (start < limit && old.charCodeAt(start) === text.charCodeAt(start)) start++;
  let oldEnd = old.length;
  let newEnd = text.length;
  while (oldEnd > start && newEnd > start && old.charCodeAt(oldEnd - 1) === text.charCodeAt(newEnd - 1)) {
    oldEnd--;
    newEnd--;
  }
  if (start === oldEnd && start === newEnd) return;
  view.dispatch({
    changes: { from: start, to: oldEnd, insert: text.slice(start, newEnd) },
    // Own undo step: never merged with typing that happened just before.
    annotations: isolateHistory.of('full'),
  });
}

async function start() {
  const filePath = new URLSearchParams(location.search).get('path');
  if (!filePath) throw new Error('No file given. Open files from a terminal with: txted <file>');

  const [configResponse, loaded] = await Promise.all([
    api('GET', '/api/config'),
    api('GET', '/api/file', { path: filePath }),
  ]);
  let config = configResponse.config; // replaced when the settings panel saves

  // Facts about the file on disk that a save must respect.
  const file = { path: loaded.path, type: loaded.type, eol: loaded.eol, bom: loaded.bom, baseMtimeMs: loaded.mtimeMs, savedDoc: null };
  const name = file.path.slice(file.path.lastIndexOf('/') + 1);
  let saving = false;

  const isDirty = () => !view.state.doc.eq(file.savedDoc);

  function showState() {
    const dirty = isDirty();
    document.title = `${dirty ? '* ' : ''}${name} - txted`;
    document.getElementById('file-name').textContent = name;
    document.getElementById('file-path').textContent = file.path.slice(0, file.path.lastIndexOf('/') + 1);
    const state = document.getElementById('file-state');
    state.textContent = dirty ? 'Modified' : file.baseMtimeMs === null ? 'New file' : 'Saved';
    state.classList.toggle('dirty', dirty);
  }

  async function save() {
    if (saving) return;
    saving = true;
    const doc = view.state.doc;
    try {
      const { mtimeMs } = await api('PUT', '/api/file', { path: file.path }, {
        content: doc.toString(), eol: file.eol, bom: file.bom, baseMtimeMs: file.baseMtimeMs,
      });
      file.baseMtimeMs = mtimeMs;
      file.savedDoc = doc;
      clearBanner('conflict');
      clearBanner('restored');
      showState();
      panels.refresh('history');
    } catch (error) {
      if (error.status === 409) showConflict();
      else showError(`Save failed, your text is still only in this tab: ${error.message}`);
    } finally {
      saving = false;
    }
  }

  /** Take the version on disk. Undo (Mod-z) brings the previous text back. */
  async function reload() {
    const disk = await api('GET', '/api/file', { path: file.path });
    clearBanner('conflict');
    if (disk.isNew) {
      file.baseMtimeMs = null;
      showBanner('deleted', 'warning', 'This file was deleted on disk. Saving will create it again.');
      return showState();
    }
    clearBanner('deleted');
    replaceDocument(view, disk.content);
    Object.assign(file, { eol: disk.eol, bom: disk.bom, baseMtimeMs: disk.mtimeMs, savedDoc: view.state.doc });
    warnMixedEol(disk);
    showState();
    panels.refresh('history');
  }

  /** Keep the text in the editor; the next save overwrites the disk version. */
  async function keepMine() {
    // Reading the file makes the server snapshot the disk version first, so it stays in history.
    const disk = await api('GET', '/api/file', { path: file.path });
    file.baseMtimeMs = disk.mtimeMs;
    clearBanner('conflict');
    showState();
  }

  function showConflict() {
    showBanner('conflict', 'warning', 'This file changed on disk while you have unsaved edits.', [
      { label: 'Reload from disk', run: reload },
      { label: 'Keep mine', run: keepMine },
    ]);
  }

  function warnMixedEol(doc) {
    if (doc.mixedEol) {
      showBanner('eol', 'warning', 'This file mixes Windows and Unix line endings. Saving will convert all of them to Unix (LF).');
    }
  }

  let checking = false;
  async function checkDisk() {
    if (document.hidden || checking || saving) return;
    checking = true;
    try {
      const { mtimeMs } = await api('GET', '/api/stat', { path: file.path });
      clearBanner('offline');
      if (mtimeMs === file.baseMtimeMs) return;
      if (isDirty()) showConflict();
      else await reload();
    } catch (error) {
      showBanner('offline', 'error', `${error.message}. Unsaved text stays in this tab; run "txted <file>" in a terminal to restart the server.`);
    } finally {
      checking = false;
    }
  }

  /** Comment syntax and categories for this file's type, from the current config. */
  const commentSettings = () => ({ syntax: config.syntax[file.type], categories: config.categories });

  function toolbarButton(label, title, run) {
    const element = document.createElement('button');
    element.textContent = label;
    element.title = title;
    // mousedown would move the focus out of the editor and drop its selection
    element.addEventListener('mousedown', (event) => event.preventDefault());
    element.addEventListener('click', run);
    document.getElementById('toolbar-buttons').append(element);
    return element;
  }
  toolbarButton('Comment', `Comment on the selection (${config.keys.comment})`, () => commentCommand(view));
  const rawButton = toolbarButton('Raw', `Show comments exactly as written in the file (${config.keys.toggleRaw})`, () => toggleRaw(view));

  const view = new EditorView({
    parent: document.getElementById('editor'),
    doc: loaded.content,
    extensions: [
      keymap.of([{ key: 'Mod-s', preventDefault: true, run: () => { save(); return true; } }]),
      basicSetup,
      EditorView.lineWrapping,
      languages[file.type](),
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
  file.savedDoc = view.state.doc;

  const panels = createPanels({
    view,
    file,
    getConfig: () => config,
    setConfig(saved) {
      config = saved;
      view.dispatch({ effects: setSettings.of(commentSettings()) });
    },
    replaceDocument: (text) => replaceDocument(view, text),
  });
  const panelButtons = [
    ['comments', 'Comments', 'List the comments of this file'],
    ['history', 'History', 'Earlier versions of this file'],
    ['settings', 'Settings', 'Comment syntax, categories and colors'],
  ].map(([name, label, title]) => [name, toolbarButton(label, title, () => {
    panels.toggle(name);
    for (const [other, button] of panelButtons) button.classList.toggle('active', panels.current() === other);
  })]);

  showState();
  warnMixedEol(loaded);
  view.focus();
  setInterval(checkDisk, POLL_MS);
  document.addEventListener('visibilitychange', checkDisk);
  window.addEventListener('beforeunload', (event) => { if (isDirty()) event.preventDefault(); });

  // For debugging from the browser console.
  window.txted = { view, file, save, reload, config: () => config, comments: () => view.state.field(commentField).comments };
}

window.addEventListener('error', (event) => showError(`Unexpected error: ${event.message}`));
window.addEventListener('unhandledrejection', (event) => showError(`Unexpected error: ${event.reason?.message ?? event.reason}`));

start().catch((error) => showError(error.message));
