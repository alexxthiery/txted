// Keeps the editor and the file on disk in step: save, save as, reload,
// and what to do when the file changed behind the editor's back.
// Nothing is written without an explicit save; every failure shows a banner.
//
// Everything outside the editor (server calls, banners, dialogs, navigation)
// goes through `io`, so the decisions here are unit tested with stand-ins.

import { Text } from '@codemirror/state';
import { isolateHistory } from '@codemirror/commands';
import { api } from './api.js';
import { showBanner, clearBanner, showError } from './banners.js';
import { changedRange } from './textdiff.js';
import { createDraftKeeper } from './unsaved.js';

const POLL_MS = 1000;

const browserIo = {
  api,
  showBanner,
  clearBanner,
  showError,
  prompt: (message, value) => window.prompt(message, value),
  confirm: (message) => window.confirm(message),
  openFile: (path) => { location.search = `?path=${encodeURIComponent(path)}`; },
  /** Run `run` after `ms`; returns a function that cancels it. */
  later: (run, ms) => { const id = setTimeout(run, ms); return () => clearTimeout(id); },
};

/**
 * @param {object} options
 * @param {{state: object, dispatch: Function}} options.view  the editor
 * @param {object} options.loaded      response of GET /api/file for the open document (with its draft, if any)
 * @param {() => void} options.onChange  called when the saved state changed (after save, reload, ...)
 * @param {typeof browserIo} [options.io]  replaced in tests
 */
export function createDiskSync({ view, loaded, onChange, io = browserIo }) {
  // Facts about the file on disk that a save must respect.
  // savedDoc is the editor text as last read from or written to disk.
  const file = {
    path: loaded.path,
    eol: loaded.eol,
    bom: loaded.bom,
    baseMtimeMs: loaded.mtimeMs,
    savedDoc: view.state.doc,
  };
  let saving = false;
  let checking = false;
  let choosingPath = false;
  let unreadableMtimeMs; // disk version that could not be loaded; do not retry it every second

  const isDirty = () => !view.state.doc.eq(file.savedDoc);

  /** Put `text` in the editor as one undo step, changing only the part that differs. */
  function replaceText(text) {
    const change = changedRange(view.state.doc.toString(), text);
    // Own undo step: never merged with typing that happened just before.
    if (change) view.dispatch({ changes: change, annotations: isolateHistory.of('full') });
  }

  // Unsaved text is kept as a draft on the server (unsaved.js).
  const drafts = createDraftKeeper({ view, file, io, replaceText, onChange: () => onChange() });

  async function save() {
    if (saving) return;
    saving = true;
    const doc = view.state.doc;
    try {
      const { mtimeMs } = await io.api('PUT', '/api/file', { path: file.path }, {
        content: doc.toString(), eol: file.eol, bom: file.bom, baseMtimeMs: file.baseMtimeMs,
      });
      file.baseMtimeMs = mtimeMs;
      file.savedDoc = doc;
      drafts.settled();
      for (const banner of ['conflict', 'restored', 'deleted', 'eol', 'unreadable']) io.clearBanner(banner);
      onChange();
    } catch (error) {
      if (error.status === 409) showConflict();
      else io.showError(`Save failed, your text is still only in this tab: ${error.message}`);
    } finally {
      saving = false;
    }
  }

  /**
   * Ask where to save: the system save dialog when the server has one,
   * otherwise a typed path. Resolves to null when the user cancels.
   */
  async function askSavePath() {
    const picked = await io.api('POST', '/api/choose-save-path', {}, { path: file.path });
    if (picked.available) {
      // The system dialog has already asked before replacing an existing file.
      return picked.path ? { target: picked.path, replaceConfirmed: true } : null;
    }
    const answer = io.prompt('Save as: a file name in the same folder, or a full path', file.path)?.trim();
    if (!answer) return null;
    const folder = file.path.slice(0, file.path.lastIndexOf('/') + 1);
    return { target: answer.startsWith('/') ? answer : folder + answer, replaceConfirmed: false };
  }

  /** Write the text to another file and continue there. The original file is left as it is on disk. */
  async function saveAs() {
    if (choosingPath) return; // the save dialog is already open
    choosingPath = true;
    let doc;
    let target;
    try {
      const choice = await askSavePath();
      if (!choice) return;
      target = choice.target;
      if (target === file.path) return save();

      doc = view.state.doc;
      const body = { content: doc.toString(), eol: file.eol, bom: file.bom };
      try {
        await io.api('PUT', '/api/file', { path: target }, { ...body, baseMtimeMs: null });
      } catch (error) {
        if (error.status !== 409) throw error; // 409: the target already exists
        if (!choice.replaceConfirmed && !io.confirm(`${target} already exists. Replace it?`)) return;
        // The server keeps the replaced file in history; it only needs to know which version we replace.
        const existing = await io.api('GET', '/api/stat', { path: target });
        await io.api('PUT', '/api/file', { path: target }, { ...body, baseMtimeMs: existing.mtimeMs });
      }
      await drafts.drop(); // the unsaved text now lives in the new file; the original has nothing pending
    } catch (error) {
      return io.showError(`Save as failed, nothing was written: ${error.message}`);
    } finally {
      choosingPath = false;
    }
    file.savedDoc = doc; // the text is safe in the new file; leave this page without a warning
    io.openFile(target);
  }

  /**
   * Take the version on disk. Undo brings the previous text back.
   * With `unlessEdited`, edits made while the file was being read win: the
   * user is asked instead of losing them.
   */
  async function reload({ unlessEdited = false } = {}) {
    const disk = await io.api('GET', '/api/file', { path: file.path });
    if (unlessEdited && isDirty()) return showConflict();
    if (isDirty()) { // the user chose the disk version over their edits: those go to history, not nowhere
      await drafts.flush();
      await drafts.discard();
    }
    drafts.settled();
    io.clearBanner('conflict');
    io.clearBanner('unreadable');
    unreadableMtimeMs = undefined;
    if (disk.isNew) {
      // Nothing on disk any more: whatever is in the editor is unsaved.
      Object.assign(file, { baseMtimeMs: null, savedDoc: Text.empty });
      io.showBanner('deleted', 'warning', 'This file was deleted on disk. Saving will create it again.');
      return onChange();
    }
    io.clearBanner('deleted');
    replaceText(disk.content);
    Object.assign(file, { eol: disk.eol, bom: disk.bom, baseMtimeMs: disk.mtimeMs, savedDoc: view.state.doc });
    warnMixedEol(disk);
    onChange();
  }

  /** Keep the text in the editor; the next save overwrites the disk version (kept in history by the server). */
  async function keepMine() {
    const { mtimeMs } = await io.api('GET', '/api/stat', { path: file.path });
    file.baseMtimeMs = mtimeMs;
    io.clearBanner('conflict');
    onChange();
  }

  function showConflict() {
    io.showBanner('conflict', 'warning', 'This file changed on disk while you have unsaved edits.', [
      { label: 'Reload from disk', run: () => reload() },
      { label: 'Keep mine', run: keepMine },
    ]);
  }

  function warnMixedEol(doc) {
    if (doc.mixedEol) {
      io.showBanner('eol', 'warning', 'This file has mixed or unusual line endings. Saving will convert all of them to Unix (LF).');
    }
  }

  /** Compare with the file on disk: reload when there is nothing to lose, ask otherwise. */
  async function checkDisk() {
    if (checking || saving) return;
    checking = true;
    try {
      let mtimeMs;
      try {
        ({ mtimeMs } = await io.api('GET', '/api/stat', { path: file.path }));
      } catch (error) {
        const advice = error.status === 0 ? '. Unsaved text stays in this tab; run "txted <file>" in a terminal to restart the server.' : '';
        return io.showBanner('offline', 'error', error.message + advice);
      }
      io.clearBanner('offline');
      if (mtimeMs === file.baseMtimeMs || mtimeMs === unreadableMtimeMs) return;
      if (isDirty()) return showConflict();
      try {
        await reload({ unlessEdited: true });
      } catch (error) {
        unreadableMtimeMs = mtimeMs;
        io.showBanner('unreadable', 'error', `The file changed on disk but could not be loaded: ${error.message}. The editor still shows the last version it read.`);
      }
    } finally {
      checking = false;
    }
  }

  /**
   * Make it safe to leave this document (open another file in this tab).
   * @returns {Promise<boolean>} false when unsaved text could not be kept
   */
  async function leave() {
    await drafts.flush();
    return drafts.safe();
  }

  /** Start following the file on disk, and warn before the tab closes with text that is not kept anywhere. Browser only. */
  function watch() {
    setInterval(() => { if (!document.hidden) checkDisk(); }, POLL_MS);
    document.addEventListener('visibilitychange', () => (document.hidden ? drafts.flush({ leaving: true }) : checkDisk()));
    window.addEventListener('beforeunload', (event) => { if (!drafts.safe()) event.preventDefault(); });
  }

  warnMixedEol(loaded);
  drafts.offer(loaded.draft, loaded);
  return {
    file, isDirty, save, saveAs, reload, replaceText, checkDisk, watch, leave,
    documentChanged: drafts.documentChanged, flushDraft: drafts.flush, safeToLeave: drafts.safe,
  };
}
