// A local file shown as it is: in a browser tab when a document links to a
// file txted does not edit, or as a picture in the Markdown preview.
// Nothing may run as a page of the editor, whose cookie can write files: only
// pictures and PDFs keep their type, everything else is shown as plain text.

import fs from 'node:fs';
import path from 'node:path';
import { readDocument } from './files.js';
import { InvalidInput } from './errors.js';

const SHOWN_AS_IS = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.pdf': 'application/pdf',
};
const MAX_BYTES = 100 * 1024 * 1024;
// Opened in a tab, the file is a document without scripts and without the editor's origin (an SVG can hold scripts).
const SANDBOX = { 'Content-Security-Policy': 'sandbox' };

/**
 * @param {string} filePath  absolute path
 * @returns {{file: string, contentType: string, headers: Record<string, string>}}
 * @throws {InvalidInput} for what cannot be shown: no such file, a folder, a file that is not text, a picture or a PDF
 */
export function viewFile(filePath) {
  if (!path.isAbsolute(filePath)) throw new InvalidInput(`path must be absolute: ${filePath}`);
  const stat = fs.statSync(filePath, { throwIfNoEntry: false });
  if (!stat) throw new InvalidInput(`no such file: ${filePath}`);
  if (stat.isDirectory()) throw new InvalidInput(`this is a folder, not a file: ${filePath}`);
  const type = SHOWN_AS_IS[path.extname(filePath).toLowerCase()];
  if (!type) {
    readDocument(filePath); // refuses what is not text, and says why
    return { file: filePath, contentType: 'text/plain; charset=utf-8', headers: SANDBOX };
  }
  if (stat.size > MAX_BYTES) throw new InvalidInput(`file too large to show (${stat.size} bytes, limit ${MAX_BYTES}): ${filePath}`);
  // The browser's own PDF viewer does not start in a sandbox, and a PDF runs nothing in the page.
  return { file: filePath, contentType: type, headers: type === 'application/pdf' ? {} : SANDBOX };
}
