// The comments of a paper, shown beside the pages of its PDF: one note per
// comment, level with its line, and a band over that line. Drawn by txted on
// top of the picture, so a comment appears without building the PDF.
// DOM only; what to show and how notes stack is notelayout.js.

import { el } from './dom.js';
import { stackNotes, sameNotes } from '../text/notelayout.js';

const GAP_PX = 6; // between two notes
const WIDTH = { share: 0.22, min: 140, max: 210 }; // of the notes column: a share of the pane, within limits

/**
 * @param {object} options
 * @param {HTMLElement} options.container  the scrollable pane; gets the class "with-notes" while notes are shown
 * @param {object} options.pdf             the pages (pdfpages.js): `pages`, `pageBox(number)`
 * @param {(file: string, line: number) => void} options.onOther  a note of another file was clicked (line 0-based)
 * @returns {{show: (notes: object[]) => void}}
 */
export function createPdfNotes({ container, pdf, onOther }) {
  let drawn = null; // the notes on screen, as last given to show()
  let placed = []; // {page element, note element, share of the page height at which it belongs}

  /** Set the height of every note: where its line is, or below the note above it. */
  function arrange() {
    const byPage = Map.groupBy(placed, (entry) => entry.page);
    for (const [page, entries] of byPage) {
      const height = page.clientHeight;
      const tops = stackNotes(entries.map((entry) => ({ top: entry.share * height, height: entry.note.offsetHeight })), GAP_PX);
      entries.forEach((entry, index) => { entry.note.style.top = `${tops[index]}px`; });
    }
  }
  // Zoom, a resized pane, a page that got its real size: the lines moved.
  new ResizeObserver(arrange).observe(pdf.pages);
  // A narrow pane gets a narrow column, so that the page stays readable.
  new ResizeObserver(() => {
    const width = Math.round(Math.min(WIDTH.max, Math.max(WIDTH.min, container.clientWidth * WIDTH.share)));
    container.style.setProperty('--notes-width', `${width}px`);
  }).observe(container);

  /**
   * Show these notes and no others.
   * @param {{file: string, line: number, text: string, comment: string, index: number|null, name: string|null,
   *   place: {page: number, x: number, y: number, width: number, height: number}}[]} notes
   *   `index`: which comment of the open file this is (a click on it is read by `noteIndexAt`); null for another file
   */
  function show(notes) {
    if (sameNotes(drawn, notes)) return; // typing elsewhere in the document changes nothing here
    drawn = notes;
    pdf.pages.querySelectorAll('.pdf-note, .pdf-note-band').forEach((old) => old.remove());
    placed = [];
    for (const item of notes) {
      const box = pdf.pageBox(item.place.page);
      if (!box) continue;
      const percent = (value, of) => `${(value / of) * 100}%`;
      const band = el('div', { className: 'pdf-note-band' });
      Object.assign(band.style, {
        left: percent(item.place.x, box.size.width), top: percent(item.place.y, box.size.height),
        width: percent(item.place.width, box.size.width), height: percent(item.place.height, box.size.height),
      });
      const note = el('div', {
        className: `pdf-note${item.index === null ? ' elsewhere' : ''}`,
        title: item.index === null ? `In ${item.name}. Click to open it and edit this comment.` : 'Click to edit or remove this comment',
        onmousedown: (event) => event.preventDefault(), // the cursor stays in the source
        onmouseenter: () => band.classList.add('lit'),
        onmouseleave: () => band.classList.remove('lit'),
      }, el('div', { className: 'pdf-note-quote', textContent: item.text }), el('div', { className: 'pdf-note-body', textContent: item.comment }));
      if (item.index === null) note.addEventListener('click', (event) => { event.stopPropagation(); onOther(item.file, item.line - 1); });
      else note.dataset.index = String(item.index);
      box.element.append(band, note);
      placed.push({ page: box.element, note, share: item.place.y / box.size.height });
    }
    // The column appears or goes: the pages change size. What is being read stays in place.
    const before = container.scrollHeight;
    const reading = container.scrollTop;
    container.classList.toggle('with-notes', placed.length > 0);
    const changed = container.scrollHeight !== before;
    if (changed && before) container.scrollTop = reading * (container.scrollHeight / before);
    arrange();
  }

  return { show };
}

/** Which comment of the open file the note under a click stands for, or null. */
export function noteIndexAt(event) {
  const index = event.target.closest?.('.pdf-note')?.dataset.index;
  return index === undefined ? null : Number(index);
}
