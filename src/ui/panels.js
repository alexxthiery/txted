// Side panel: list of comments, version history, settings.
// One panel is visible at a time; each is rebuilt from current state when
// shown or when that state changes, so no panel keeps a copy of anything.

import { EditorView } from '@codemirror/view';
import { commentField } from '../state/decorations.js';
import { removeCommentFrom, rewriteComments } from './commands.js';
import { api, ApiError } from '../logic/api.js';
import { showBanner, clearBanner } from './banners.js';
import { el } from './dom.js';
import { renderSettings, showFileSyntax } from './settings.js';

const QUOTE_LENGTH = 90;

function shorten(text) {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > QUOTE_LENGTH ? oneLine.slice(0, QUOTE_LENGTH) + '…' : oneLine;
}

function formatBytes(bytes) {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} kB`;
}

/**
 * @param {object} options
 * @param {EditorView} options.view
 * @param {{path: string}} options.file
 * @param {string} options.type  file type of the open document ('md', 'tex')
 * @param {(file: string, line: number) => void} options.goTo  open another file at a 0-based line
 * @param {() => object} options.getConfig
 * @param {() => object} options.getDefaults  the settings a new installation starts with
 * @param {(config: object) => void} options.setConfig   apply a config saved in the settings panel
 * @param {(text: string) => void} options.replaceText  put a version in the editor as an undoable change
 * @returns {{toggle: (name: string) => void, current: () => string|null, refresh: (name: string) => void}}
 */
export function createPanels({ view, file, type, getConfig, getDefaults, setConfig, replaceText, goTo }) {
  const panel = document.getElementById('panel');
  let open = null;

  // LaTeX: the files of the paper with their comments, as the server last listed
  // them. Null for other file types and for a file with no main document.
  let paper = null;

  async function loadPaper({ showCurrent = false } = {}) {
    if (type !== 'tex') return;
    try {
      paper = await api('GET', '/api/latex/comments', { path: file.path });
    } catch (error) {
      // 400: this file has no main document, it is listed alone. 0: no server, which the page already says.
      if (!(error instanceof ApiError) || (error.status !== 400 && error.status !== 0)) throw error;
      paper = null;
    }
    if (open !== 'comments') return;
    renderComments();
    if (showCurrent) panel.querySelector('.panel-file.current')?.scrollIntoView({ block: 'start' });
  }
  // Comments are added in other tabs, and by agents.
  window.addEventListener('focus', () => { if (open === 'comments') loadPaper(); });

  /** A comment of this file: taken from the editor, so it is there as soon as it is typed. */
  function ownItem(comment) {
    const jump = () => {
      // Cursor just before the comment: it stays collapsed and scrolls into view.
      view.dispatch({ selection: { anchor: comment.from }, effects: EditorView.scrollIntoView(comment.from, { y: 'center' }) });
      view.focus();
    };
    const remove = el('button', {
      className: 'panel-remove',
      textContent: '×',
      title: 'Remove this comment (keeps the text)',
      onclick: (event) => { event.stopPropagation(); removeCommentFrom(view, comment); },
    });
    return el('div', { className: 'panel-item panel-item-comment', onclick: jump },
      el('div', { className: 'panel-item-head' },
        el('div', { className: 'panel-quote', textContent: shorten(comment.text) }), remove),
      el('div', { className: 'panel-comment', textContent: comment.body }));
  }

  /** A comment of another file of the paper: a click opens that file there. */
  function otherItem(entry, comment) {
    return el('div', { className: 'panel-item panel-item-comment', title: `Open ${entry.name} at this comment`, onclick: () => goTo(entry.path, comment.line - 1) },
      el('div', { className: 'panel-quote', textContent: shorten(comment.text) }),
      el('div', { className: 'panel-comment', textContent: comment.comment }));
  }

  function renderComments() {
    const { comments, settings } = view.state.field(commentField);
    panel.style.setProperty('--cmt', settings.color);
    const own = { current: true, name: file.path.slice(file.path.lastIndexOf('/') + 1), items: comments.map(ownItem) };
    // One group per file, in the order the paper reads; this file's group is the live one.
    const groups = (paper?.files ?? []).map((entry) => (entry.path === file.path
      ? { ...own, name: entry.name }
      : { ...entry, items: entry.comments.map((comment) => otherItem(entry, comment)) }));
    if (!groups.some((group) => group.current)) groups.unshift(own);
    const shown = groups.filter((group) => group.items.length || group.problem);
    const total = shown.reduce((sum, group) => sum + group.items.length, 0);
    const heading = el('h2', { textContent: `Comments (${total})` });

    if (shown.every((group) => group.current)) { // nothing to say about other files: a plain list
      const where = paper ? 'paper' : 'file';
      const empty = el('p', { className: 'panel-note', textContent: `No comments in this ${where}. Select text and press ${getConfig().keys.comment}.` });
      return panel.replaceChildren(heading, ...(own.items.length ? own.items : [empty]));
    }
    panel.replaceChildren(heading, ...shown.flatMap((group) => [
      el('div', {
        className: `panel-file${group.current ? ' current' : ''}`,
        title: group.current ? 'The open file' : `Open ${group.name}`,
        onclick: group.current ? null : () => goTo(group.path, 0),
      }, el('span', { textContent: group.name }), el('span', { textContent: `${group.items.length}${group.draft ? ', unsaved' : ''}` })),
      ...(group.problem ? [el('p', { className: 'panel-note', textContent: group.problem })] : []),
      ...group.items,
    ]));
  }

  async function renderHistory() {
    panel.replaceChildren(el('h2', { textContent: 'History' }), el('p', { className: 'panel-note', textContent: 'Loading…' }));
    const { snapshots } = await api('GET', '/api/history', { path: file.path });
    if (open !== 'history') return; // closed or switched while loading
    const items = snapshots.map((snapshot, index) => {
      const when = new Date(snapshot.time).toLocaleString();
      const restore = async () => {
        const { content } = await api('GET', '/api/history/item', { path: file.path, id: snapshot.id });
        replaceText(content);
        showBanner('restored', 'info', `Loaded the version of ${when}. It is not saved yet: save to keep it, undo to go back.`,
          [{ label: 'Dismiss', run: () => clearBanner('restored') }]);
        view.focus();
      };
      return el('div', { className: 'panel-item', onclick: restore, title: 'Load this version into the editor' },
        el('div', { className: 'panel-quote', textContent: when }),
        el('div', { className: 'panel-comment', textContent: formatBytes(snapshot.bytes) + (index === 0 ? ' · latest' : '') }));
    });
    const note = el('p', {
      className: 'panel-note',
      textContent: snapshots.length
        ? 'One version per save, and per change found on disk. Click one to load it; nothing is overwritten until you save.'
        : 'No versions yet. One is kept each time this file is saved.',
    });
    panel.replaceChildren(el('h2', { textContent: `History (${snapshots.length})` }), note, ...items);
  }

  // How the open file writes its comments, for the settings panel.
  const fileSyntax = {
    setting: () => getConfig().syntax[type],
    read() {
      const { syntax, source, comments } = view.state.field(commentField);
      return { syntax, source, comments: comments.length };
    },
    rewrite: (syntax) => rewriteComments(view, syntax),
  };

  const renderers = {
    comments: renderComments,
    history: renderHistory,
    settings: () => renderSettings(panel, { config: getConfig(), defaults: getDefaults(), onSaved: setConfig, file: fileSyntax }),
  };

  return {
    current: () => open,
    toggle(name) {
      if (!renderers[name]) throw new Error(`unknown panel: ${name}`);
      open = open === name ? null : name;
      panel.hidden = open === null;
      if (open) renderers[open]();
      if (open === 'comments') loadPaper({ showCurrent: true }); // the other files of the paper follow
    },
    /** Rebuild panel `name` if it is the visible one. Of the settings, only what they say about the file: the form may be half filled in. */
    refresh(name) {
      if (open !== name) return;
      if (name === 'settings') showFileSyntax(panel, fileSyntax);
      else renderers[name]();
    },
  };
}
