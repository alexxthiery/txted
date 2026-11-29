// Following a link of a rendered document. Where a link leads is links.js;
// this opens it. DOM only.

import { linkTarget, viewUrl } from '../text/links.js';

/** With Cmd or Ctrl held, a document opens in a new tab. */
function followLink(target, event, openDocument) {
  // Everything but a document opens beside the editor, never in its place: the text being written stays on screen.
  if (target.kind === 'web') window.open(target.url, '_blank', 'noopener');
  else if (target.kind === 'file') window.open(viewUrl(target.path), '_blank', 'noopener');
  else if (target.kind === 'document' && (event.metaKey || event.ctrlKey)) window.open(`/?path=${encodeURIComponent(target.path)}`, '_blank');
  else if (target.kind === 'document') openDocument(target.path, 0);
}

/**
 * Follow the links clicked inside `container`.
 * @param {HTMLElement} container  holds the rendered document
 * @param {string} documentPath    the document: its links are relative to it
 * @param {(path: string, line: number) => void} openDocument  open a file in this tab, keeping unsaved work
 */
export function followLinksIn(container, documentPath, openDocument) {
  // Caught on the way down: a click handler of the container itself would take the click for something else.
  container.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[href]');
    if (!link) return;
    const target = linkTarget(link.getAttribute('href'), documentPath);
    event.preventDefault(); // the browser would ask the txted server for "plot.py", or leave the editor for a web page
    if (target.kind !== 'here') event.stopPropagation();
    followLink(target, event, openDocument);
  }, true);
}
