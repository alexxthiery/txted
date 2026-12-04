// Settings panel: comment delimiters per file type, the comment color, line widths.
// The form edits a copy of the config; Save sends it to the server, which is
// the only place settings are validated. Its error message is shown as is.
// The delimiters are those of files without comments: the panel also says how
// the open file writes its own, and offers to rewrite them (see ../text/filesyntax.js).

import { api } from '../logic/api.js';
import { el } from './dom.js';
import { sameSyntax, syntaxExample } from '../text/filesyntax.js';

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

const WHY = {
  line: 'as its syntax line says',
  default: 'the default, which its comments are in',
  setting: 'your setting',
  paper: 'as in the other files of this paper',
};

/**
 * Say in the form how the open file writes its comments, and offer to rewrite them when that is not the setting.
 * @param {HTMLElement} container  where the settings form is
 * @param {object} file
 * @param {() => {syntax: object, source: string, comments: number}} file.read  the file as the editor reads it now
 * @param {() => object} file.setting    the saved syntax of this machine for the file's type
 * @param {(syntax: object) => string|null} file.rewrite  rewrite the comments; returns a problem to show, or null
 */
export function showFileSyntax(container, file) {
  const box = container.querySelector('.settings-file');
  if (!box) return; // the form is not on screen
  const { syntax, source, comments } = file.read();
  const mine = file.setting();
  const example = (shown) => el('code', { textContent: syntaxExample(shown) });
  const parts = [el('legend', { textContent: 'This file' })];
  if (comments === 0 && source === 'paper') {
    parts.push(el('p', {}, 'No comments yet. The first one is written ', example(syntax), `: ${WHY.paper}.`));
  } else if (comments === 0 && source !== 'line') {
    parts.push(el('p', { textContent: 'No comments yet. The first one is written with your setting.' }));
  } else {
    parts.push(el('p', {}, 'Comments are written ', example(syntax), `: ${WHY[source]}.`));
    if (!sameSyntax(syntax, mine)) {
      const status = el('p', { className: 'settings-status error' });
      parts.push(
        el('button', { type: 'button', className: 'settings-rewrite', onclick: () => { status.textContent = file.rewrite(mine) ?? ''; } }, 'Rewrite them as ', example(mine)),
        el('p', { className: 'panel-note', textContent: 'One step, which undo takes back. The file changes on disk when you save.' }),
        status);
    }
  }
  box.replaceChildren(...parts);
}

/**
 * Draw the settings form into `container`.
 * @param {HTMLElement} container
 * @param {object} options
 * @param {object} options.config                 the settings to show (not modified)
 * @param {object} options.defaults               what "Reset to defaults" shows
 * @param {string} [options.note]                 message shown under the buttons
 * @param {object} options.file                   the open file, as showFileSyntax takes it
 * @param {(config: object) => void} options.onSaved  called with the config the server accepted
 */
export function renderSettings(container, { config, defaults, onSaved, file, note = '' }) {
  const draft = structuredClone(config);
  const status = el('p', { className: 'settings-status', textContent: note });
  // Reset only fills the form: nothing changes until Save, so a slip is harmless.
  const reset = () => renderSettings(container, {
    config: defaults, defaults, onSaved, file, note: 'Defaults loaded into the form. Press Save settings to apply them.',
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
    el('fieldset', { className: 'settings-file' }),
    ...Object.keys(draft.syntax).map((type) => syntaxSection(type, draft.syntax[type])),
    el('p', { className: 'panel-note', textContent: 'Spaces count: "{{ " writes a space after the braces. These delimiters are for files that have no comments yet; in a LaTeX paper that has comments, such a file is written as the paper is. A file that has comments keeps the way they are written and, when that is not the default, says so in a line at its top: it reads the same on every machine.' }),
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
  showFileSyntax(container, file);
}
