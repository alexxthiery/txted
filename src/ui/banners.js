// Messages shown under the toolbar: errors, warnings, hints.
// Every failure in the page ends up here, visible, rather than in the console.

import { el } from './dom.js';

const find = (id) => document.getElementById('banners').querySelector(`[data-id="${CSS.escape(id)}"]`);

/**
 * Show a banner. A banner with the same id is replaced.
 * @param {string} id
 * @param {'error'|'warning'|'info'} kind
 * @param {string} message
 * @param {{label: string, run: () => void}[]} actions  buttons shown after the message
 */
export function showBanner(id, kind, message, actions = []) {
  const existing = find(id);
  if (existing && existing.dataset.message === message) return; // already shown; keep buttons stable
  const banner = el('div', { className: `banner banner-${kind}` },
    el('span', { textContent: message }),
    ...actions.map((action) => el('button', { textContent: action.label, onclick: action.run })));
  banner.dataset.id = id;
  banner.dataset.message = message;
  if (existing) existing.replaceWith(banner);
  else document.getElementById('banners').append(banner);
}

export function clearBanner(id) {
  find(id)?.remove();
}

/** A red banner that stays until dismissed. */
export function showError(message) {
  const id = `error:${message}`;
  showBanner(id, 'error', message, [{ label: 'Dismiss', run: () => clearBanner(id) }]);
}
