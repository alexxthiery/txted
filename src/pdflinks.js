// The links of a PDF page (table of contents, references, citations, web
// addresses) as clickable areas laid over its picture. DOM only; the pdf.js
// objects are passed in.

import { el } from './dom.js';

/**
 * Where a link inside the document leads.
 * @returns {Promise<{page: number, y: number} | null>}  page 1-based; y is the
 *   share of that page's height, from its top, at which the target sits
 */
async function destination(doc, dest) {
  const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest; // a named destination, or the thing itself
  if (!Array.isArray(explicit)) return null;
  const [ref, kind, ...numbers] = explicit;
  const index = typeof ref === 'object' ? await doc.getPageIndex(ref) : ref;
  const viewport = (await doc.getPage(index + 1)).getViewport({ scale: 1 });
  // How the target is given depends on the kind: "XYZ left top zoom", "FitH top"; others mean the whole page.
  const top = kind?.name === 'XYZ' ? numbers[1] : ['FitH', 'FitBH'].includes(kind?.name) ? numbers[0] : null;
  const y = typeof top === 'number' ? viewport.convertToViewportPoint(0, top)[1] : 0;
  return { page: index + 1, y: Math.min(1, Math.max(0, y / viewport.height)) };
}

/**
 * One element per link of `page`, placed in percent of the page so that it
 * stays right at any zoom. A link into the document calls `goTo`; a web
 * address opens in a new tab.
 * @param {object} doc   pdf.js document
 * @param {object} page  pdf.js page
 * @param {(target: {page: number, y: number}) => void} goTo
 * @returns {Promise<HTMLElement[]>}
 */
export async function pageLinks(doc, page, goTo) {
  const viewport = page.getViewport({ scale: 1 });
  const percent = (value, of) => `${(value / of) * 100}%`;
  const links = (await page.getAnnotations()).filter((annotation) => annotation.subtype === 'Link' && (annotation.dest || annotation.url));
  return links.map((annotation) => {
    // The rectangle is given by two opposite corners, in PDF coordinates (from the bottom left).
    const [x1, y1] = viewport.convertToViewportPoint(annotation.rect[0], annotation.rect[1]);
    const [x2, y2] = viewport.convertToViewportPoint(annotation.rect[2], annotation.rect[3]);
    const link = el('a', { className: 'pdf-link', title: annotation.url ?? 'Go to this place in the PDF' });
    Object.assign(link.style, {
      left: percent(Math.min(x1, x2), viewport.width), top: percent(Math.min(y1, y2), viewport.height),
      width: percent(Math.abs(x2 - x1), viewport.width), height: percent(Math.abs(y2 - y1), viewport.height),
    });
    link.addEventListener('mousedown', (event) => event.preventDefault()); // the cursor stays in the source
    link.addEventListener('click', async (event) => {
      event.stopPropagation(); // not a click on the page, which would go to the source
      if (annotation.url) return window.open(annotation.url, '_blank', 'noopener'); // pdf.js only passes on http, https, mailto, ftp, tel
      const target = await destination(doc, annotation.dest);
      return target && goTo(target);
    });
    return link;
  });
}
