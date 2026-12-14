// Which notes the PDF pane shows, and when: the comments of the whole paper,
// the open file's taken from the editor, each placed at its line of the PDF on
// screen. Nothing here builds the PDF: a comment shows as soon as it is typed.
// Drawing is pdfnotes.js, the rules are notelayout.js; this asks the server.

import { api } from '../logic/api.js';
import { el } from './dom.js';
import { createPdfNotes } from './pdfnotes.js';
import { noteItems, placedNotes, lineKey, carriedPlaces } from '../text/notelayout.js';

const NOTES_KEY = 'txted.pdf.notes'; // 'off' when the user hid the notes

/**
 * @param {object} options
 * @param {HTMLElement} options.container  the scrollable preview pane
 * @param {object} options.pdf             the pages (pdfpages.js)
 * @param {string} options.path            the open document
 * @param {() => {index: number, line: number, lastLine: number, text: string, body: string}[]} options.getComments
 *   the comments of the open file as they are in the editor (lines 0-based: where the text starts, where the comment ends)
 * @param {(line: number) => number} options.toSavedLine  line of the edited text -> line of the text the PDF on screen was built from
 * @param {(file: string, line: number) => void} options.onOther  a note of another file was clicked (line 0-based)
 * @returns {{toggle: HTMLElement, commentsChanged: () => void, pdfChanged: (moved?: ((line: number) => number)|null) => void}}
 *   `toggle`: the button that shows and hides the notes, for the caller to place
 */
export function createPaperNotes({ container, pdf, path, getComments, toSavedLine, onOther }) {
  const notes = createPdfNotes({ container, pdf, onOther });
  let placeOf = new Map(); // line (lineKey) -> where it is in the PDF on screen, or null
  let before = new Map(); // the same for the PDF shown before, used until this one has been searched
  let paper = null; // the comments of the other files, as the server last listed them
  let generation = 0; // counts the PDFs shown: an answer about an older one is dropped
  let asking = false; // one request at a time: the server looks every line up in a process of its own
  let on = localStorage.getItem(NOTES_KEY) !== 'off';
  let frame = null;

  async function show() {
    if (!on || !pdf.hasDocument()) return notes.show([]);
    const items = noteItems(getComments(), paper, path, toSavedLine);
    // At once, with the places already known: an edit to a comment costs no request.
    notes.show(placedNotes(items, placeOf, before));
    const unknown = items.filter((item) => !placeOf.has(lineKey(item)));
    if (unknown.length === 0 || asking) return;
    const asked = generation;
    asking = true;
    // A comment on one line is marked on the first typeset line of that source line, which may be a whole
    // paragraph; one that runs over several lines on every typeset line of them.
    const places = await api('POST', '/api/latex/places', { path }, { lines: unknown.map(({ file, line, to }) => (to > line ? { file, line, to } : { file, line })) })
      .then((reply) => reply.places, () => null); // no answer: the build's own message says what is wrong
    asking = false;
    if (places && asked === generation) {
      unknown.forEach((item, index) => placeOf.set(lineKey(item), places[index]));
      before = new Map();
    }
    // Again with what the editor holds by now, and for the PDF now on screen. Not after a failure: that would ask forever.
    if (places || asked !== generation) showSoon();
  }

  /** At most once per frame, however fast the typing. */
  function showSoon() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(show);
  }

  async function loadPaper() {
    try {
      paper = await api('GET', '/api/latex/comments', { path });
    } catch {
      paper = null; // no main document, or no server: the open file's comments alone
    }
    showSoon();
  }

  const toggle = el('button', {
    className: `pdf-notes-toggle${on ? ' active' : ''}`,
    textContent: 'Notes',
    title: 'Show the comments of the paper beside the pages',
    onmousedown: (event) => event.preventDefault(), // the cursor stays in the source
    onclick: () => {
      on = !on;
      localStorage.setItem(NOTES_KEY, on ? 'on' : 'off');
      toggle.classList.toggle('active', on);
      showSoon();
    },
  });

  return {
    toggle,
    /** A comment of the open file was added, changed or removed. */
    commentsChanged: showSoon,
    /**
     * Another PDF is on screen: every line may have moved, and other files may have new comments.
     * `moved`: where the lines of the open file are in the text this PDF was built from (0-based), when they have other numbers there.
     */
    pdfChanged(moved = null) {
      generation++;
      // The notes stay where they are until the new places are known.
      if (placeOf.size > 0) before = moved ? carriedPlaces(placeOf, path, moved) : placeOf;
      placeOf = new Map();
      showSoon();
      loadPaper();
    },
  };
}
