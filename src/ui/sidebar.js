// Left sidebar: where am I, and where can I go. Two views, one at a time:
// "outline" (the headings of the open document) and "files" (the folder tree).
// DOM only: headings come from outline.js, path logic from paths.js, folder
// contents from the server.

import { EditorView } from '@codemirror/view';
import { api, ApiError } from '../logic/api.js';
import { el } from './dom.js';
import { outline, headingAtLine, paperOutline } from '../text/outline.js';
import { includesOf } from '../text/texproject.js';
import { dirname, basename, foldersDownTo, explorerRoot, sortEntries, SORT_ORDERS, ago, resolvePath } from '../text/paths.js';

const VIEW_KEY = 'txted.sidebar';
const FILES_KEY = 'txted.files';
const OUTLINE_DELAY_MS = 200;

/**
 * @param {object} options
 * @param {EditorView} options.view
 * @param {{path: string}} options.file
 * @param {'md'|'tex'} options.type
 * @param {() => object} options.getSyntax   comment syntax in use
 * @param {() => Promise<boolean>} options.leave  make it safe to leave this document; false if unsaved text could not be kept
 * @param {(file: string, line: number) => void} options.goTo  open another file at a 0-based line
 * @param {(name: string|null) => void} options.onToggle  which view is shown changed
 */
export function createSidebar({ view, file, type, getSyntax, leave, goTo, onToggle }) {
  const sidebar = document.getElementById('sidebar');
  let open = null; // 'outline' | 'files' | null
  let timer = null;

  // Outline. For LaTeX it covers the whole paper: the other files as the server
  // last read them, this one from the editor, so that it follows the typing.

  let paper = null; // {root, files: Map(path -> {headings, includes})}; null: this file alone
  let own = { headings: [], includes: [] }; // this file, as of the last render

  /** The headings to show, and the index of the one that holds the cursor. */
  function outlineNow() {
    const line = view.state.doc.lineAt(view.state.selection.main.head).number - 1;
    if (!paper) return { entries: own.headings.map((heading) => ({ ...heading, path: file.path })), current: headingAtLine(own.headings, line) };
    return paperOutline(paper.root, (path) => (path === file.path ? own : paper.files.get(path)), { path: file.path, line });
  }

  async function loadPaper() {
    if (type !== 'tex') return;
    try {
      const listed = await api('GET', '/api/latex/outline', { path: file.path });
      paper = { root: listed.root, files: new Map(listed.files.map((entry) => [entry.path, entry])) };
    } catch (error) {
      // 400: this file has no main document, its own headings are shown. 0: no server, which the page already says.
      if (!(error instanceof ApiError) || (error.status !== 400 && error.status !== 0)) throw error;
      paper = null;
    }
    if (open === 'outline') renderOutline();
  }

  function markCurrentHeading() {
    const { current } = outlineNow();
    sidebar.querySelectorAll('.side-heading').forEach((item, index) => {
      item.classList.toggle('current', index === current);
      if (index === current) item.scrollIntoView({ block: 'nearest' });
    });
  }

  function jumpTo(line) {
    const pos = view.state.doc.line(Math.min(line + 1, view.state.doc.lines)).from; // the outline may be a moment behind the text
    view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 12 }) });
    view.focus();
  }

  function renderOutline() {
    const text = view.state.doc.toString();
    const folder = paper && dirname(paper.root); // TeX resolves every \input from the main file's folder
    own = {
      headings: outline(text, type, getSyntax()),
      includes: paper ? includesOf(text).filter((include) => include.kind !== 'bib').map((include) => ({ path: resolvePath(folder, include.file), line: include.line })) : [],
    };
    const { entries } = outlineNow();
    const top = Math.min(...entries.map((entry) => entry.level));
    const items = entries.map((entry) => {
      const elsewhere = entry.path !== file.path;
      const item = el('div', {
        className: 'side-item side-heading',
        textContent: entry.title,
        title: elsewhere ? `${entry.title}\nin ${entry.path.slice(folder.length + 1)}` : entry.title,
        onclick: () => (elsewhere ? goTo(entry.path, entry.line) : jumpTo(entry.line)),
      });
      item.style.paddingLeft = `${10 + 14 * (entry.level - top)}px`;
      return item;
    });
    const empty = el('p', { className: 'panel-note', textContent: `No headings in this ${paper ? 'paper' : 'document'}.` });
    sidebar.replaceChildren(el('h2', { textContent: 'Outline' }), ...(items.length ? items : [empty]));
    markCurrentHeading();
  }

  // Files

  const folderOfFile = dirname(file.path);
  const remembered = JSON.parse(localStorage.getItem(FILES_KEY) ?? '{}');
  let root = explorerRoot(remembered.root, folderOfFile);
  let order = SORT_ORDERS[remembered.order] ? remembered.order : 'name';
  const expanded = new Set([...(remembered.expanded ?? []), ...foldersDownTo(root, folderOfFile)]);
  const listings = new Map(); // folder -> its listing, or {error}

  const remember = () => localStorage.setItem(FILES_KEY, JSON.stringify({ root, order, expanded: [...expanded] }));

  async function load(folder) {
    try {
      listings.set(folder, await api('GET', '/api/dir', { path: folder }));
    } catch (error) {
      listings.set(folder, { error: error.message, entries: [], parent: null }); // shown in the tree, in place of the contents
    }
  }

  async function openFile(entry, event) {
    const url = `/?path=${encodeURIComponent(entry.path)}`;
    if (event.metaKey || event.ctrlKey) return window.open(url, '_blank');
    if (entry.path === file.path) return undefined;
    // Unsaved text is kept as a draft and restored when this file is opened again.
    if (!(await leave()) && !window.confirm('Your unsaved changes could not be kept as a draft. Open the other file anyway?')) return undefined;
    return location.assign(url);
  }

  async function toggleFolder(folder) {
    if (expanded.has(folder)) expanded.delete(folder);
    else expanded.add(folder);
    remember();
    await renderFiles();
  }

  function rows(folder, depth) {
    const listing = listings.get(folder);
    if (!listing) return [];
    if (listing.error) return [el('p', { className: 'panel-note', textContent: listing.error })];
    const now = Date.now();
    return sortEntries(listing.entries, order).flatMap((entry) => {
      const isOpen = expanded.has(entry.path);
      const row = el('div', {
        className: `side-item side-${entry.kind}${isOpen ? ' open' : ''}${entry.path === file.path ? ' current' : ''}`,
        title: entry.kind === 'file' ? `${entry.path}\nClick to open here; Cmd-click for a new tab.` : entry.path,
        onclick: (event) => (entry.kind === 'dir' ? toggleFolder(entry.path) : openFile(entry, event)),
      }, el('span', { className: 'side-name', textContent: entry.name }));
      if (entry.draft && entry.path !== file.path) row.append(el('span', { className: 'side-draft', title: 'Has unsaved changes kept as a draft' }));
      // Sorted by date: say how long ago, so that the order explains itself.
      if (order === 'modified') row.append(el('span', { className: 'side-age', textContent: ago(entry.mtimeMs, now), title: new Date(entry.mtimeMs).toLocaleString() }));
      row.style.paddingLeft = `${10 + 14 * depth + (entry.kind === 'file' ? 10 : 0)}px`; // files line up with folder names, past the triangle
      return entry.kind === 'dir' && isOpen ? [row, ...rows(entry.path, depth + 1)] : [row];
    });
  }

  async function renderFiles() {
    const wanted = [root, ...[...expanded].filter((folder) => foldersDownTo(root, folder).length > 0)];
    await Promise.all(wanted.map(load));
    if (open !== 'files') return; // closed or switched while loading
    const parent = listings.get(root).parent;
    const up = el('button', {
      textContent: 'Up',
      title: parent ? `Show ${parent}` : '',
      disabled: !parent,
      onclick: async () => { expanded.add(root); root = parent; remember(); await renderFiles(); },
    });
    const sort = el('select', {
      title: 'Order of the files. Folders always come first.',
      onchange: async (event) => { order = event.target.value; remember(); await renderFiles(); },
    }, ...Object.entries(SORT_ORDERS).map(([value, label]) => el('option', { value, textContent: label, selected: value === order })));
    sidebar.replaceChildren(
      el('h2', { title: root }, el('span', { textContent: basename(root) || '/' }), sort, up),
      ...rows(root, 0));
    sidebar.querySelector('.side-file.current')?.scrollIntoView({ block: 'nearest' });
  }

  const renderers = { outline: renderOutline, files: renderFiles };

  function toggle(name) {
    if (!renderers[name]) throw new Error(`unknown sidebar view: ${name}`);
    open = open === name ? null : name;
    sidebar.hidden = open === null;
    localStorage.setItem(VIEW_KEY, open ?? '');
    if (open) renderers[open]();
    if (open === 'outline') loadPaper(); // the rest of the paper follows
    view.requestMeasure(); // the editor got wider or narrower
    onToggle(open);
  }

  // New files appear, drafts come and go: look again when the window is used again.
  window.addEventListener('focus', () => {
    if (open === 'files') renderFiles();
    if (open === 'outline') loadPaper();
  });

  const stored = localStorage.getItem(VIEW_KEY);
  if (renderers[stored]) toggle(stored);

  return {
    toggle,
    /** The document changed: bring the outline up to date after a short pause. */
    documentChanged() {
      if (open !== 'outline') return;
      clearTimeout(timer);
      timer = setTimeout(renderOutline, OUTLINE_DELAY_MS);
    },
    /** The cursor moved: highlight the section it is in. */
    cursorMoved() {
      if (open === 'outline') markCurrentHeading();
    },
  };
}
