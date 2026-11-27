// Calls to the local server, and the banners that report problems to the user.
// Every failure ends up visible on the page: nothing is swallowed.

export class ApiError extends Error {
  /** @param {number} status HTTP status, or 0 when the server could not be reached */
  constructor(status, message, data = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

/** Call the JSON API. Resolves with the response body, rejects with ApiError. */
export async function api(method, route, query = {}, body) {
  let response;
  try {
    response = await fetch(`${route}?${new URLSearchParams(query)}`, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'cannot reach the txted server');
  }
  const data = await response.json();
  if (!response.ok) throw new ApiError(response.status, data.error, data);
  return data;
}

function button(label, run) {
  const element = document.createElement('button');
  element.textContent = label;
  element.addEventListener('click', run);
  return element;
}

/**
 * Show a banner under the toolbar. A banner with the same id is replaced.
 * @param {string} id
 * @param {'error'|'warning'|'info'} kind
 * @param {string} message
 * @param {{label: string, run: () => void}[]} actions
 */
export function showBanner(id, kind, message, actions = []) {
  const container = document.getElementById('banners');
  const existing = container.querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (existing && existing.dataset.message === message) return; // already shown; keep buttons stable
  const banner = document.createElement('div');
  banner.className = `banner banner-${kind}`;
  banner.dataset.id = id;
  banner.dataset.message = message;
  const text = document.createElement('span');
  text.textContent = message;
  banner.append(text, ...actions.map((action) => button(action.label, action.run)));
  if (existing) existing.replaceWith(banner);
  else container.append(banner);
}

export function clearBanner(id) {
  document.getElementById('banners').querySelector(`[data-id="${CSS.escape(id)}"]`)?.remove();
}

/** A red banner that stays until dismissed. */
export function showError(message) {
  const id = `error:${message}`;
  showBanner(id, 'error', message, [{ label: 'Dismiss', run: () => clearBanner(id) }]);
}
