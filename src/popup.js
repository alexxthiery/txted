// The small box in which a comment is typed or edited.
// Plain DOM, no CodeMirror: the caller says where to show it and what to do
// with the result.

import { el } from './dom.js';

let closeCurrent = null;

const button = (label, className, run) => el('button', { type: 'button', textContent: label, className, onclick: run });

/**
 * Show the popup. Only one is open at a time.
 * Enter confirms, Shift-Enter adds a line, Esc cancels.
 * @param {object} options
 * @param {{left: number, top: number, bottom: number}} options.anchor  screen position of the commented text
 * @param {string} options.body        initial comment text
 * @param {(body: string) => string|null} options.onSubmit
 *        applies the comment; returns a problem to display, or null when done
 * @param {() => void} [options.onRemove]  present when editing an existing comment
 * @param {() => void} options.onClose     called once, however the popup closes
 */
export function openPopup({ anchor, body, onSubmit, onRemove, onClose }) {
  closeCurrent?.();

  const input = el('textarea', { rows: 2, placeholder: 'Comment', value: body });
  const problem = el('div', { className: 'popup-problem' });

  function submit() {
    const message = onSubmit(input.value);
    if (message) {
      problem.textContent = message;
      input.focus();
    } else close();
  }

  function close() {
    if (closeCurrent !== close) return;
    closeCurrent = null;
    document.removeEventListener('mousedown', onOutsideClick, true);
    popup.remove();
    onClose();
  }

  function onOutsideClick(event) {
    if (!popup.contains(event.target)) close();
  }

  const buttons = el('div', { className: 'popup-buttons' },
    ...(onRemove ? [button('Remove comment', 'popup-remove', () => { onRemove(); close(); })] : []),
    button('Cancel', '', close),
    button(onRemove ? 'Save' : 'Add', 'popup-confirm', submit));
  const popup = el('div', { className: 'popup' }, input, problem, buttons);

  // Esc cancels from anywhere in the box; Enter confirms from the text area
  // (on a button, Enter presses that button, as usual).
  popup.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    // Tab goes round the box. Done here: Safari, as it comes, does not stop at buttons.
    if (event.key === 'Tab') {
      event.preventDefault();
      const stops = [input, ...buttons.children];
      stops[(stops.indexOf(document.activeElement) + (event.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
    }
  });
  input.addEventListener('keydown', (event) => {
    // isComposing: Enter that confirms an input-method candidate is not a submit.
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); submit(); }
  });

  document.body.append(popup);

  // Below the text when there is room, above it otherwise; never off screen.
  const { width, height } = popup.getBoundingClientRect();
  const below = anchor.bottom + 6;
  const top = below + height > window.innerHeight ? Math.max(8, anchor.top - height - 6) : below;
  popup.style.top = `${top}px`;
  popup.style.left = `${Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8))}px`;

  closeCurrent = close;
  document.addEventListener('mousedown', onOutsideClick, true);
  input.focus();
  input.select();
}
