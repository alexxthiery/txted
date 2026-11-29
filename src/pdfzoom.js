// Zoom of the PDF pane: the control at its top right, pinch and Cmd-scroll.
// 1 fits the page to the width of the pane. The zoom reaches the stylesheet as
// the variable --pdf-zoom of the pane, and is kept in this browser. DOM only.

import { el } from './dom.js';

const ZOOM_KEY = 'txted.pdf.zoom';
const ZOOM = { min: 0.5, max: 4, step: 1.2 };

/** The zoom to use for a wanted value: within the limits, 1 when it is not a number. */
function zoomWithin(value) {
  return Number.isFinite(value) && value > 0 ? Math.min(ZOOM.max, Math.max(ZOOM.min, value)) : 1;
}

/**
 * @param {HTMLElement} container  the scrollable pane
 * @param {() => void} onChange    the pages changed size
 * @returns {HTMLElement} the control, for the caller to place in the pane
 */
export function createPdfZoom(container, onChange) {
  let zoom = 1;
  const label = el('button', { title: 'Fit the page to the width of the pane', onclick: () => setZoom(1) });
  function setZoom(wanted) {
    // The place being read stays put.
    const before = container.scrollHeight;
    const place = container.scrollTop;
    zoom = zoomWithin(wanted);
    container.style.setProperty('--pdf-zoom', String(zoom));
    container.scrollTop = before ? place * (container.scrollHeight / before) : 0;
    label.textContent = `${Math.round(zoom * 100)}%`;
    localStorage.setItem(ZOOM_KEY, String(zoom));
    onChange();
  }
  setZoom(Number(localStorage.getItem(ZOOM_KEY) ?? 1));
  // A pinch on a trackpad arrives as a wheel event with ctrlKey set.
  container.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    setZoom(zoom * Math.exp(-event.deltaY / 300));
  }, { passive: false });

  return el('span', {
    className: 'pdf-zoom',
    onmousedown: (event) => event.preventDefault(), // a click here must not take the cursor out of the source
  },
  el('button', { textContent: '−', title: 'Zoom out', onclick: () => setZoom(zoom / ZOOM.step) }),
  label,
  el('button', { textContent: '+', title: 'Zoom in (or pinch, or Cmd-scroll)', onclick: () => setZoom(zoom * ZOOM.step) }));
}
