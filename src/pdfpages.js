// The pages of a PDF, drawn into a scrollable pane with pdf.js: which pages
// hold a picture, a mark on one place, what point of a page a click hit, and
// following the PDF's own links (pdflinks.js makes them; zoom is pdfzoom.js).
// DOM only. It knows nothing about LaTeX; texview.js decides what to show.
//
// Only the pages near the visible part of the pane hold a drawn canvas. A page
// keeps its old picture until the new one is ready, so a new version of the
// document does not flash.

// The "legacy" build: the standard one calls JavaScript functions that Safari
// 18 does not have (Map.getOrInsertComputed) and fails there. Same API.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { el } from './dom.js';
import { pageLinks } from './pdflinks.js';
import { createPdfZoom } from './pdfzoom.js';

pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.js'; // built from pdfjs-dist, served by the txted server

const DRAW_MARGIN = '1000px 0px'; // pages this close to the visible part are drawn ahead of scrolling
const MAX_PIXEL_RATIO = 2; // sharper costs memory: a page is 13 MB at 2
const REDRAW_DELAY_MS = 200;
const LETTER = { width: 612, height: 792 }; // until the first page is known

/**
 * @param {HTMLElement} container  the scrollable pane
 * @returns {object} `pages`, `zoomControl` and `backControl` are elements for the caller to place in the pane
 */
export function createPdfPages(container) {
  const pages = el('div', { className: 'pdf-pages' });
  const mark = el('div', { className: 'pdf-mark' });
  let doc = null; // the pdf.js document on screen
  let firstSize = LETTER; // page size in PDF points
  const sizes = new WeakMap(); // page element -> its size in PDF points
  const drawnFrom = new WeakMap(); // page element -> the document its canvas shows
  const near = new Set(); // page elements close to the visible part

  const sizeOf = (element) => sizes.get(element) ?? firstSize;

  async function draw(element) {
    const shown = doc;
    if (!shown || drawnFrom.get(element) === shown || element.clientWidth === 0) return;
    drawnFrom.set(element, shown); // claimed now, so that a second call does not draw it again
    try {
      const page = await shown.getPage(Number(element.dataset.page));
      const size = page.getViewport({ scale: 1 });
      sizes.set(element, { width: size.width, height: size.height });
      element.style.aspectRatio = `${size.width} / ${size.height}`;
      const scale = (element.clientWidth * Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO)) / size.width;
      const viewport = page.getViewport({ scale });
      const canvas = el('canvas', { width: Math.floor(viewport.width), height: Math.floor(viewport.height) });
      await page.render({ canvas, viewport }).promise;
      const links = await pageLinks(shown, page, followLink);
      if (doc !== shown || !near.has(element)) return; // replaced by a newer document, or scrolled away meanwhile
      element.querySelectorAll('canvas, .pdf-link').forEach((old) => old.remove());
      element.prepend(canvas);
      element.append(...links);
    } catch (error) {
      if (doc !== shown) return; // a document that was replaced stops drawing: expected
      drawnFrom.delete(element);
      throw error;
    }
  }

  function undraw(element) {
    element.querySelectorAll('canvas, .pdf-link').forEach((old) => old.remove());
    drawnFrom.delete(element);
  }

  const observer = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) { near.add(target); draw(target); } else { near.delete(target); undraw(target); }
    }
  }, { root: container, rootMargin: DRAW_MARGIN });

  /** One element per page; existing ones stay, with their picture, so nothing jumps. */
  function layout(count) {
    while (pages.children.length > count) {
      observer.unobserve(pages.lastChild);
      near.delete(pages.lastChild);
      pages.lastChild.remove();
    }
    while (pages.children.length < count) {
      const element = el('div', { className: 'pdf-page' });
      element.dataset.page = String(pages.children.length + 1);
      element.style.aspectRatio = `${firstSize.width} / ${firstSize.height}`;
      pages.append(element);
      observer.observe(element);
    }
  }

  // The pages changed size (pane resized, zoom): the pictures are stretched by
  // the stylesheet until they are drawn again at the new size.
  let widthDrawn = 0;
  let redrawTimer = null;
  function redrawSoon() {
    clearTimeout(redrawTimer);
    redrawTimer = setTimeout(() => {
      if (pages.clientWidth === widthDrawn) return;
      widthDrawn = pages.clientWidth;
      for (const element of near) { drawnFrom.delete(element); draw(element); }
    }, REDRAW_DELAY_MS);
  }
  new ResizeObserver(redrawSoon).observe(container);

  const zoomControl = createPdfZoom(container, redrawSoon);

  // Links inside the document: go there, and offer the way back.
  const cameFrom = []; // scroll positions before each link followed
  const backControl = el('button', {
    className: 'pdf-back',
    textContent: 'Back',
    title: 'Back to where you were before following the link',
    hidden: true,
    onmousedown: (event) => event.preventDefault(),
    onclick: () => { container.scrollTop = cameFrom.pop(); backControl.hidden = cameFrom.length === 0; },
  });
  function followLink({ page, y }) {
    const element = pages.children[page - 1];
    if (!element) return;
    cameFrom.push(container.scrollTop);
    backControl.hidden = false;
    const box = element.getBoundingClientRect();
    container.scrollTop += box.top - container.getBoundingClientRect().top + y * box.height - 12;
  }

  return {
    pages,
    zoomControl,
    backControl,
    hasDocument: () => doc !== null,
    /** The element of a page (1-based) and its size in PDF points; null when there is no such page. */
    pageBox(number) {
      const element = pages.children[number - 1];
      return element ? { element, size: sizeOf(element) } : null;
    },

    /** Show a PDF (its bytes) in place of the current one. */
    async show(data) {
      // isEvalSupported off: nothing in a PDF gets to run as script in this page.
      const next = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
      const first = (await next.getPage(1)).getViewport({ scale: 1 });
      firstSize = { width: first.width, height: first.height };
      const old = doc;
      doc = next;
      layout(next.numPages);
      for (const element of near) draw(element);
      old?.loadingTask.destroy(); // frees the worker's copy; pictures already drawn stay
    },

    /** The point of a page under a click: {page (1-based), x, y} in PDF points from its top left; null outside a page. */
    pointAt(event) {
      const element = event.target.closest?.('.pdf-page');
      if (!element) return null;
      const size = sizeOf(element);
      const box = element.getBoundingClientRect();
      const points = (offset, length, of) => Math.max(0, (offset / length) * of);
      return { page: Number(element.dataset.page), x: points(event.clientX - box.left, box.width, size.width), y: points(event.clientY - box.top, box.height, size.height) };
    },

    /**
     * Mark a place {page, x, y, width, height} (PDF points).
     * @param {'center'|'start'|null} scroll  bring it into view: 'center' only if it is not visible, 'start' always, null never
     */
    markPlace(place, scroll) {
      const element = pages.children[place.page - 1];
      if (!element) return;
      const size = sizeOf(element);
      const percent = (value, of) => `${(value / of) * 100}%`;
      Object.assign(mark.style, {
        left: percent(place.x, size.width), top: percent(place.y, size.height), width: percent(place.width, size.width), height: percent(place.height, size.height),
      });
      element.append(mark);
      const box = mark.getBoundingClientRect();
      const pane = container.getBoundingClientRect();
      const visible = box.top >= pane.top && box.bottom <= pane.bottom;
      if (scroll === 'start' || (scroll === 'center' && !visible)) mark.scrollIntoView({ block: scroll });
    },
  };
}
