// Settings panel: comment delimiters per file type, the comment color, line widths.
// The form edits a copy of the config; Save sends it to the server, which is
// the only place settings are validated. Its error message is shown as is.

import { api } from '../logic/api.js';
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
 * @param {object} options.config                 the settings to show (not modified)
 * @param {object} options.defaults               what "Reset to defaults" shows
 * @param {string} [options.note]                 message shown under the buttons
 * @param {(config: object) => void} options.onSaved  called with the config the server accepted
 */
export function renderSettings(container, { config, defaults, onSaved, note = '' }) {
  const draft = structuredClone(config);
  const status = el('p', { className: 'settings-status', textContent: note });
  // Reset only fills the form: nothing changes until Save, so a slip is harmless.
  const reset = () => renderSettings(container, {
    config: defaults, defaults, onSaved, note: 'Defaults loaded into the form. Press Save settings to apply them.',
  });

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
      el('legend', { textContent: 'Appearance' }),
      el('label', { className: 'settings-color' },
        el('input', { type: 'color', value: draft.color, oninput: (event) => { draft.color = event.target.value; } }),
        'Comment color'),
      ...Object.entries({ source: 'Source', preview: 'Preview' }).map(([pane, label]) =>
        el('label', { className: 'settings-width' },
          el('input', {
            type: 'number', min: 30, max: 300, value: draft.lineWidth[pane],
            // An empty or half-typed field is sent as it is; the server says what is wrong with it.
            oninput: (event) => { draft.lineWidth[pane] = event.target.value === '' ? null : Number(event.target.value); },
          }),
          `${label}: characters per line`))),
    el('div', { className: 'settings-buttons' },
      el('button', { type: 'button', className: 'settings-save', textContent: 'Save settings', onclick: save }),
      el('button', { type: 'button', textContent: 'Reset to defaults', onclick: reset })),
    status,
    el('p', { className: 'panel-note', textContent: 'Shortcuts are set in the config file (see "txted --status" for its location).' }),
  );
}
