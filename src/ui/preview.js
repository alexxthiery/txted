// The preview pane: which panes are shown (source / split / preview), how the
// width is shared between them, keeping the previewer in step with the editor,
// and moving between the two.
// It knows nothing about Markdown: it talks to a previewer (see mdview.js).

import { EditorView } from '@codemirror/view';
import { makeDraggable } from './resize.js';

export const LAYOUTS = ['source', 'split', 'preview'];
const LAYOUT_KEY = 'txted.layout';
const SPLIT_KEY = 'txted.split';
const MIN_SHARE = 0.15; // neither pane can be dragged narrower than this share
const UPDATE_DELAY_MS = 60; // typing a word redraws once, not once per letter
const MAX_DELAY_MS = 2000;

/**
 * Share of the two panes' width that the source gets when the divider is
 * dragged to horizontal position `x`; the panes start at `left` and are
 * `width` wide together.
 */
export function splitRatio(x, left, width) {
  if (!(width > 0)) return 0.5;
  return Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, (x - left) / width));
}

/**
 * @param {object} options
 * @param {EditorView} options.view
 * @param {HTMLElement} options.container  the pane's element
 * @param {HTMLElement} options.divider    the bar between source and preview
 * @param {object} options.previewer       {update, positionAt, commentAt, reveal, topLine, scrollToLine}; see mdview.js, and texview.js for one that follows the files on disk
 * @param {(index: number, anchor: object) => void} options.onComment  a comment was clicked in the preview
 * @param {() => void} options.onChosen  the selected text of the preview was right-clicked: it is to be commented on
 * @param {(layout: string) => void} options.onLayout  the layout changed
 * @param {(file: string, line: number) => void} [options.onOtherFile]  a click led to a line (0-based) of another file
 */
export function createPreviewPane({ view, container, divider, previewer, onComment, onChosen, onLayout, onOtherFile }) {
  let layout = 'source';
  let timer = null;
  let shownDoc = null; // the document the preview currently shows
  let lastCostMs = 0; // how long the last redraw kept the page busy

  const visible = () => layout !== 'source';
  const lineOf = (pos) => view.state.doc.lineAt(pos).number - 1;
  const startOf = (line) => view.state.doc.line(Math.min(line + 1, view.state.doc.lines)).from;

  /** Mark, and scroll to, the part of the preview that holds the cursor. */
  function cursorMoved() {
    if (!visible() || shownDoc !== view.state.doc) return;
    const started = performance.now();
    previewer.reveal(lineOf(view.state.selection.main.head));
    performance.measure('txted:preview-reveal', { start: started, end: performance.now() });
  }

  function refresh() {
    clearTimeout(timer);
    if (!visible() || shownDoc === view.state.doc) return;
    const started = performance.now();
    shownDoc = view.state.doc;
    previewer.update(shownDoc.toString());
    // A redraw replaced the elements: mark the cursor's part again. A preview of the
    // files on disk did not change by typing, and must not scroll because of it.
    if (!previewer.followsDisk) cursorMoved();
    lastCostMs = performance.now() - started;
  }

  /** The document changed: redraw shortly. Nothing is rendered while the pane is hidden. */
  function documentChanged() {
    if (!visible()) return;
    clearTimeout(timer);
    // A redraw blocks typing while it runs. When one is expensive (a huge table
    // or paragraph is a single block), wait for a longer pause before the next.
    timer = setTimeout(refresh, Math.min(MAX_DELAY_MS, Math.max(UPDATE_DELAY_MS, 4 * lastCostMs)));
  }

  /** Something other than the text changed what the preview shows (the comment syntax). */
  function invalidate() {
    shownDoc = null;
    refresh();
  }

  /** The file was saved or reloaded: a preview made from the files on disk is out of date. */
  function fileChanged() {
    if (!previewer.followsDisk) return;
    previewer.changedOnDisk();
    // Not through refresh(): that would also bring the cursor's line into view,
    // and a save must not scroll the preview away from what is being read.
    if (visible()) previewer.update(view.state.doc.toString());
    else shownDoc = null; // built when the pane is shown again
  }

  function setLayout(next) {
    if (!LAYOUTS.includes(next)) throw new Error(`unknown layout: ${next}`);
    // A pane that was hidden opens where the reader was in the other one. Read
    // that place now, before the pane they are looking at is hidden.
    let sourceTop = null;
    let previewTop = null;
    if (layout === 'source' && next !== 'source') sourceTop = lineOf(view.lineBlockAtHeight(view.scrollDOM.scrollTop).from);
    if (layout === 'preview' && next !== 'preview' && shownDoc === view.state.doc) previewTop = previewer.topLine();

    layout = next;
    document.body.dataset.layout = next;
    localStorage.setItem(LAYOUT_KEY, next);
    refresh();
    view.requestMeasure(); // the editor may have been hidden or resized
    if (sourceTop !== null) previewer.scrollToLine(sourceTop);
    if (previewTop !== null) view.dispatch({ effects: EditorView.scrollIntoView(startOf(previewTop), { y: 'start' }) });
    onLayout(next);
  }

  container.addEventListener('click', async (event) => {
    if (!window.getSelection().isCollapsed) return; // the user dragged to select text, not to jump
    // A redraw was pending: positions would be off. (Not for a preview of the files on disk.)
    if (shownDoc !== view.state.doc && !previewer.followsDisk) return refresh();

    const comment = previewer.commentAt(event);
    if (comment !== null) {
      return onComment(comment, { left: event.clientX, top: event.clientY, bottom: event.clientY });
    }
    const position = await previewer.positionAt(event); // some previewers have to ask the server
    if (!position) return;
    if (position.file) return layout === 'preview' ? undefined : onOtherFile(position.file, position.line);
    const anchor = Math.min(startOf(position.line) + position.column, view.state.doc.line(Math.min(position.line + 1, view.state.doc.lines)).to);
    if (layout === 'preview') {
      // Reading: stay in the preview. The place is kept as the cursor, so the
      // source is there when the reader switches back to it.
      return view.dispatch({ selection: { anchor } });
    }
    view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: 'center' }) });
    view.focus();
  });

  /**
   * What is selected in the preview, for a comment: null when nothing is, or when this previewer has no text to
   * select; else what the previewer makes of it, {problem} or {range, anchor, done} (see commentOnChosen).
   */
  function selected() {
    const selection = window.getSelection();
    if (!previewer.selected || !visible() || selection.isCollapsed || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    if (!container.contains(range.commonAncestorContainer)) return null;
    if (shownDoc !== view.state.doc) { // a redraw was pending: what is selected is no longer the document
      refresh();
      return { problem: 'The preview has just been redrawn. Select the text again.' };
    }
    return previewer.selected(range);
  }

  // A right-click on the selected text comments on it, as in the source; anywhere else the browser's own menu is
  // left alone. Whether the click is on the selection is read when the button goes down: Safari selects the word
  // under a right-click before it asks for the menu.
  let onSelection = false;
  container.addEventListener('mousedown', (event) => {
    const selection = window.getSelection();
    onSelection = previewer.selected !== undefined && (event.button === 2 || event.ctrlKey) && !selection.isCollapsed &&
      [...selection.getRangeAt(0).getClientRects()].some((box) => event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom);
  });
  container.addEventListener('contextmenu', (event) => {
    if (!onSelection) return;
    onSelection = false;
    event.preventDefault();
    onChosen();
  });

  // The divider: drag to share the width, double-click for an even split.
  const workspace = container.parentElement;
  function setSplit(share, remember) {
    workspace.style.setProperty('--split', String(share));
    if (remember) localStorage.setItem(SPLIT_KEY, String(share));
    view.requestMeasure();
  }
  function dragTo(event) {
    const left = view.dom.parentElement.getBoundingClientRect().left;
    const right = container.getBoundingClientRect().right;
    setSplit(splitRatio(event.clientX, left, right - left), false);
  }
  makeDraggable(divider, {
    onMove: dragTo,
    onEnd: () => localStorage.setItem(SPLIT_KEY, workspace.style.getPropertyValue('--split')),
    onReset: () => setSplit(0.5, true),
  });

  const storedSplit = Number(localStorage.getItem(SPLIT_KEY));
  setSplit(storedSplit >= MIN_SHARE && storedSplit <= 1 - MIN_SHARE ? storedSplit : 0.5, false);
  const storedLayout = localStorage.getItem(LAYOUT_KEY);
  setLayout(LAYOUTS.includes(storedLayout) ? storedLayout : 'source');

  /** The comments of the document changed: a previewer that draws them itself wants to know at once. */
  const commentsChanged = () => previewer.commentsChanged?.();

  return { setLayout, documentChanged, cursorMoved, invalidate, fileChanged, commentsChanged, selected };
}
