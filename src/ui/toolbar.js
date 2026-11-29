// The toolbar: its groups of buttons, and the name and saved state of the open
// file, shown there and in the title of the tab. DOM only.

import { el } from './dom.js';

/** A run of related buttons, added to the toolbar. `className` "segmented" joins alternatives into one control. */
export function toolbarGroup(className = '') {
  const group = el('span', { className: `toolbar-group ${className}`.trim() });
  document.getElementById('toolbar-buttons').append(group);
  return group;
}

/** A button added to `group`; `title` is its tooltip. */
export function toolbarButton(group, label, title, run) {
  const button = el('button', {
    textContent: label,
    title,
    onclick: run,
    // mousedown would move the focus out of the editor and drop its selection
    onmousedown: (event) => event.preventDefault(),
  });
  group.append(button);
  return button;
}

/**
 * Show which file is open and whether it holds unsaved text.
 * @param {object} state
 * @param {string} state.path     absolute path of the open file
 * @param {boolean} state.dirty   the editor differs from the file on disk
 * @param {boolean} state.isNew   the file is not on disk yet
 */
export function showFileState({ path, dirty, isNew }) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  document.title = `${dirty ? '* ' : ''}${name} - txted`;
  document.getElementById('file-name').textContent = name;
  document.getElementById('file-path').textContent = path.slice(0, path.lastIndexOf('/') + 1);
  const state = document.getElementById('file-state');
  state.textContent = dirty ? 'Modified' : isNew ? 'New file' : 'Saved';
  state.classList.toggle('dirty', dirty);
}
