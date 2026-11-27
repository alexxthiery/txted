// Settings panel: comment delimiters per file type, categories and colors.
// The form edits a copy of the config; Save sends it to the server, which is
// the only place settings are validated. Its error message is shown as is.

import { api } from './api.js';
import { el } from './dom.js';

const FILE_TYPE_LABELS = { md: 'Markdown', tex: 'LaTeX' };
const DELIMITER_LABELS = { open: 'Before the text', mid: 'Between text and comment', close: 'After the comment' };

function textInput(value, onInput, className = '') {
  return el('input', { type: 'text', value, className, spellcheck: false, oninput: (event) => onInput(event.target.value) });
}

function syntaxSection(type, syntax) {
  const rows = Object.entries(DELIMITER_LABELS).map(([name, label]) =>
    el('label', { className: 'settings-row' }, el('span', { textContent: label }),
      textInput(syntax[name], (value) => { syntax[name] = value; }, 'mono')));
  const balanced = el('input', { type: 'checkbox', checked: syntax.balanced, onchange: (event) => { syntax.balanced = event.target.checked; } });
  return el('fieldset', {},
    el('legend', { textContent: `${FILE_TYPE_LABELS[type] ?? type} comments` }),
    ...rows,
    el('label', { className: 'settings-check' }, balanced, 'Delimiters are LaTeX braces (match { } pairs)'));
}

/**
 * Draw the settings form into `container`.
 * @param {HTMLElement} container
 * @param {object} options
 * @param {object} options.config                 current config (not modified)
 * @param {(config: object) => void} options.onSaved  called with the config the server accepted
 */
export function renderSettings(container, { config, onSaved }) {
  const draft = structuredClone(config);
  const status = el('p', { className: 'settings-status' });
  const categoryList = el('div');

  function drawCategories() {
    categoryList.replaceChildren(...draft.categories.map((category, index) =>
      el('div', { className: 'settings-category' },
        el('input', { type: 'color', value: category.color, oninput: (event) => { category.color = event.target.value; } }),
        textInput(category.tag, (value) => { category.tag = value; }),
        el('button', {
          type: 'button', textContent: '×', title: 'Remove this category',
          onclick: () => { draft.categories.splice(index, 1); drawCategories(); },
        }))));
  }
  drawCategories();

  async function save() {
    status.className = 'settings-status';
    status.textContent = 'Saving…';
    try {
      const { config: saved } = await api('PUT', '/api/config', {}, draft);
      onSaved(saved);
      status.textContent = 'Saved. Applied to this tab; other open tabs pick it up when reloaded.';
    } catch (error) {
      status.className = 'settings-status error';
      status.textContent = error.message;
    }
  }

  container.replaceChildren(
    el('h2', { textContent: 'Settings' }),
    ...Object.keys(draft.syntax).map((type) => syntaxSection(type, draft.syntax[type])),
    el('p', { className: 'panel-note', textContent: 'Spaces count: "{{ " writes a space after the braces. Comments already in your files are not converted when delimiters change.' }),
    el('fieldset', {},
      el('legend', { textContent: 'Categories' }),
      categoryList,
      el('button', {
        type: 'button', textContent: 'Add category',
        onclick: () => { draft.categories.push({ tag: 'new', color: '#7c3aed' }); drawCategories(); },
      })),
    el('p', { className: 'panel-note', textContent: 'A comment is written "tag: text". The first category is the default.' }),
    el('button', { type: 'button', className: 'settings-save', textContent: 'Save settings', onclick: save }),
    status,
    el('p', { className: 'panel-note', textContent: 'Shortcuts are set in the config file (see "txted --status" for its location).' }),
  );
}
