// Tiny DOM helper shared by the panels.

/**
 * Create an element. `props` are assigned as properties (className,
 * textContent, onclick, ...); `children` are appended (nodes or strings).
 */
export function el(tag, props = {}, ...children) {
  const element = Object.assign(document.createElement(tag), props);
  element.append(...children);
  return element;
}
