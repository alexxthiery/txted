// Where a link or a picture address written in a document leads. Pure, no DOM.
// An address without a scheme is a file on this machine, relative to the
// document: left to the browser it would be asked of the txted server itself,
// which has no such page.

import { isDocument } from './filetypes.js';
import { dirname, resolvePath } from './paths.js';

const OUTSIDE = /^([a-z][a-z0-9+.-]*:|\/\/)/i; // a scheme (https:, mailto:) or a host (//example.org)

/** `text` with its percent-escapes read; as written when they are not escapes ("100%"). */
function unescaped(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * @param {string} href          as written in the document; the Markdown renderer has percent-encoded spaces
 * @param {string} documentPath  absolute path of the document that holds it
 * @returns {{kind: 'web', url: string} | {kind: 'document', path: string} | {kind: 'file', path: string} | {kind: 'here', id: string}}
 *   web: leads outside this machine; document: a file txted edits; file: any other
 *   file or folder of this machine; here: a place in the document itself, named by `id` ('' when the link names none)
 */
export function linkTarget(href, documentPath) {
  if (OUTSIDE.test(href)) return { kind: 'web', url: href };
  const name = href.replace(/[?#].*$/s, ''); // what follows is for a web server, or names a place inside the file
  if (name === '') return { kind: 'here', id: unescaped(/#(.*)$/s.exec(href)?.[1] ?? '') };
  const path = resolvePath(dirname(documentPath), unescaped(name));
  return { kind: isDocument(path) ? 'document' : 'file', path };
}

/** The address at which the server shows a local file as it is (GET /api/view). */
export const viewUrl = (path) => `/api/view?path=${encodeURIComponent(path)}`;

/** Where the page loads a picture from, given the address written in the document: a local file comes through the server. */
export function imageAddress(src, documentPath) {
  const target = linkTarget(src, documentPath);
  return target.path ? viewUrl(target.path) : src;
}
