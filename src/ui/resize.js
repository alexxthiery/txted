// Dragging the edge between two areas: the split bar, the sidebar, the side
// panel. One gesture everywhere: drag to resize, double-click to reset.

/**
 * Width of a panel while its edge is dragged to horizontal position `x`.
 * @param {number} x  pointer position
 * @param {{left: number, right: number}} bounds  the area the panel sits in
 * @param {'left'|'right'} side  which side of that area the panel is on
 * @param {{min: number, max: number}} limits  in pixels
 */
export function draggedWidth(x, bounds, side, { min, max }) {
  const width = side === 'left' ? x - bounds.left : bounds.right - x;
  return Math.round(Math.min(max, Math.max(min, width)));
}

/**
 * A panel whose width is dragged at `handle` and remembered in this browser.
 * The width reaches the stylesheet as the CSS variable `variable` on `area`.
 * Browser only.
 * @param {object} options
 * @param {HTMLElement} options.handle
 * @param {HTMLElement} options.area      the element the panel and its neighbours sit in
 * @param {'left'|'right'} options.side   which side of `area` the panel is on
 * @param {string} options.variable       e.g. '--sidebar-width'
 * @param {string} options.key            localStorage key
 * @param {number} options.initial        default width in px
 * @param {{min: number, max: number}} options.limits
 * @param {() => void} options.onResize   the layout changed
 */
export function resizablePanel({ handle, area, side, variable, key, initial, limits, onResize }) {
  const set = (width) => { area.style.setProperty(variable, `${width}px`); onResize(); };
  const remember = () => localStorage.setItem(key, String(parseInt(area.style.getPropertyValue(variable), 10)));
  const stored = Number(localStorage.getItem(key));
  set(stored >= limits.min && stored <= limits.max ? stored : initial);
  makeDraggable(handle, {
    onMove: (event) => set(draggedWidth(event.clientX, area.getBoundingClientRect(), side, limits)),
    onEnd: remember,
    onReset: () => { set(initial); remember(); },
  });
}

/**
 * Make `handle` a drag handle. Browser only.
 * @param {HTMLElement} handle
 * @param {object} actions
 * @param {(event: PointerEvent) => void} actions.onMove  called while dragging
 * @param {() => void} [actions.onEnd]    the drag ended: the place to remember the size
 * @param {() => void} [actions.onReset]  double-click
 */
export function makeDraggable(handle, { onMove, onEnd = () => {}, onReset = () => {} }) {
  function end() {
    handle.removeEventListener('pointermove', onMove);
    document.body.classList.remove('resizing');
    onEnd();
  }
  handle.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    handle.setPointerCapture(event.pointerId); // keep receiving moves when the pointer leaves the thin handle
    document.body.classList.add('resizing'); // no text selection while dragging
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', end, { once: true });
    handle.addEventListener('pointercancel', end, { once: true });
  });
  handle.addEventListener('dblclick', onReset);
}
