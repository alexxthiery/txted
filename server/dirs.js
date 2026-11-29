// Folder listings for the file explorer: sub-folders and the documents txted edits.

import fs from 'node:fs';
import path from 'node:path';
import { InvalidInput } from './errors.js';
import { isDocument } from '../src/text/filetypes.js';

const SKIPPED = new Set(['node_modules']);
const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });

/**
 * @param {string} dirPath  absolute path of a folder
 * @param {(filePath: string) => boolean} [hasDraft]  whether a file has unsaved work kept as a draft
 * @returns {{path: string, parent: string|null, entries: {name: string, path: string, kind: 'dir'|'file', draft: boolean, mtimeMs: number}[]}}
 *   folders first, then documents, each in natural order; hidden names are left out
 */
export function listDirectory(dirPath, hasDraft = () => false) {
  if (!path.isAbsolute(dirPath)) throw new InvalidInput(`path must be absolute: ${dirPath}`);
  const stat = fs.statSync(dirPath, { throwIfNoEntry: false });
  if (!stat) throw new InvalidInput(`folder does not exist: ${dirPath}`);
  if (!stat.isDirectory()) throw new InvalidInput(`not a folder: ${dirPath}`);

  const folders = [];
  const files = [];
  for (const name of fs.readdirSync(dirPath)) {
    if (name.startsWith('.') || SKIPPED.has(name)) continue;
    const entryPath = path.join(dirPath, name);
    const entry = fs.statSync(entryPath, { throwIfNoEntry: false }); // follows links; a broken link is skipped
    if (entry?.isDirectory()) folders.push({ name, path: entryPath, kind: 'dir', draft: false, mtimeMs: entry.mtimeMs });
    else if (entry?.isFile() && isDocument(name)) files.push({ name, path: entryPath, kind: 'file', draft: hasDraft(entryPath), mtimeMs: entry.mtimeMs });
  }
  const parent = path.dirname(dirPath);
  return { path: dirPath, parent: parent === dirPath ? null : parent, entries: [...folders.sort(byName), ...files.sort(byName)] };
}
