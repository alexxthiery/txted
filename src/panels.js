// Side panel: list of comments, version history, settings.
// One panel is visible at a time; each is rebuilt from current state when
// shown or when that state changes, so no panel keeps a copy of anything.

import { EditorView } from '@codemirror/view';
import { commentField, colorOf } from './decorations.js';
import { removeComment } from './commands.js';
import { api, showBanner, clearBanner } from './api.js';
import { el } from './dom.js';
import { renderSettings } from './settings.js';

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
 * @param {() => object} options.getConfig
 * @param {(config: object) => void} options.setConfig   apply a config saved in the settings panel
 * @param {(text: string) => void} options.replaceDocument
 * @returns {{toggle: (name: string) => void, current: () => string|null, refresh: (name: string) => void}}
 */
export function createPanels({ view, file, getConfig, setConfig, replaceDocument }) {
  const panel = document.getElementById('panel');
  let open = null;

  function renderComments() {
    const { comments, settings } = view.state.field(commentField);
    const items = comments.map((comment) => {
      const color = colorOf(comment.tag, settings.categories);
      const jump = () => {
        // Cursor just before the comment: it stays collapsed and scrolls into view.
        view.dispatch({ selection: { anchor: comment.from }, effects: EditorView.scrollIntoView(comment.from, { y: 'center' }) });
        view.focus();
      };
      const remove = el('button', {
        className: 'panel-remove',
        textContent: '×',
        title: 'Remove this comment (keeps the text)',
        onclick: (event) => { event.stopPropagation(); removeComment(view, comment); },
      });
      const item = el('div', { className: 'panel-item', onclick: jump },
        el('div', { className: 'panel-item-head' },
          el('span', { className: 'panel-tag', textContent: comment.tag ?? 'untagged' }), remove),
        el('div', { className: 'panel-quote', textContent: shorten(comment.text) }),
        el('div', { className: 'panel-comment', textContent: comment.body }));
      item.style.setProperty('--cmt', color);
      return item;
    });
    const empty = el('p', { className: 'panel-note', textContent: `No comments in this file. Select text and press ${getConfig().keys.comment}.` });
    panel.replaceChildren(el('h2', { textContent: `Comments (${comments.length})` }), ...(items.length ? items : [empty]));
  }

  async function renderHistory() {
    panel.replaceChildren(el('h2', { textContent: 'History' }), el('p', { className: 'panel-note', textContent: 'Loading…' }));
    const { snapshots } = await api('GET', '/api/history', { path: file.path });
    if (open !== 'history') return; // closed or switched while loading
    const items = snapshots.map((snapshot, index) => {
      const when = new Date(snapshot.time).toLocaleString();
      const restore = async () => {
        const { content } = await api('GET', '/api/history/item', { path: file.path, id: snapshot.id });
        replaceDocument(content);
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

  const renderers = {
    comments: renderComments,
    history: renderHistory,
    settings: () => renderSettings(panel, { config: getConfig(), onSaved: setConfig }),
  };

  return {
    current: () => open,
    toggle(name) {
      if (!renderers[name]) throw new Error(`unknown panel: ${name}`);
      open = open === name ? null : name;
      panel.hidden = open === null;
      if (open) renderers[open]();
    },
    /** Rebuild panel `name` if it is the visible one. */
    refresh(name) {
      if (open === name) renderers[name]();
    },
  };
}
