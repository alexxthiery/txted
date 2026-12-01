// Which LaTeX file is the main document of a given file, and what that
// document is made of. Reads files; the text rules are in src/text/texproject.js.

import fs from 'node:fs';
import path from 'node:path';
import { includesOf, externalsOf, magicRoot, isRootDocument } from '../src/text/texproject.js';
import { InvalidInput } from './errors.js';

const SEARCH_LEVELS = 3; // parent folders searched for the main file
const MAX_BYTES = 5 * 1024 * 1024;

/** Text of a file; null when there is no such file; empty when it is too large to be LaTeX source. */
function readText(file) {
  try {
    return fs.statSync(file).size > MAX_BYTES ? '' : fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

/** Everything the main file `root` pulls in, directly or through other files. */
function projectOf(root) {
  const base = path.dirname(root); // TeX resolves every \input from the folder it runs in
  const files = new Set();
  const auxFolders = new Set();
  const externals = new Set();
  const visit = (file) => {
    if (files.has(file)) return;
    const text = readText(file);
    if (text === null) return; // named but not there: TeX reports it
    files.add(file);
    if (file.endsWith('.bib')) return;
    for (const include of includesOf(text)) {
      const folder = path.dirname(include.file);
      const inside = folder !== '.' && !folder.startsWith('..') && !path.isAbsolute(folder);
      if (include.kind === 'include' && inside) auxFolders.add(folder);
      visit(path.resolve(base, include.file));
    }
    for (const name of externalsOf(text)) {
      // Only a main document next to this one: TeX looks for "<name>.aux", which a build folder holds at its top.
      const other = path.join(base, name);
      const otherText = name.includes('/') || other === root ? '' : readText(other) ?? '';
      if (isRootDocument(otherText) && !magicRoot(otherText)) externals.add(other);
    }
  };
  visit(root);
  return { root, files, auxFolders: [...auxFolders], externals: [...externals] };
}

/**
 * The LaTeX project a file belongs to.
 * The main file is, in this order: the one named by a "% !TEX root" line, the
 * file itself if it has \documentclass, or a file with \documentclass in the
 * same folder or one of the folders above that includes it.
 * @param {string} filePath  absolute path
 * @returns {{root: string, files: Set<string>, auxFolders: string[], externals: string[]}}
 *   `files`: absolute paths of the main file and all it pulls in;
 *   `auxFolders`: folders (relative to the main file's) in which TeX writes .aux files;
 *   `externals`: the main documents in the same folder whose labels this one reads (\externaldocument).
 * @throws {InvalidInput} when no main file can be found
 */
export function findProject(filePath) {
  const text = readText(filePath) ?? '';
  const named = magicRoot(text);
  if (named) {
    const root = path.resolve(path.dirname(filePath), named);
    if (readText(root) === null) throw new InvalidInput(`the "% !TEX root" line of ${filePath} names ${root}, which does not exist`);
    return projectOf(root);
  }
  if (isRootDocument(text)) return projectOf(filePath);

  let folder = path.dirname(filePath);
  for (let level = 0; level <= SEARCH_LEVELS; level++) {
    for (const name of fs.readdirSync(folder).filter((entry) => entry.endsWith('.tex')).sort()) {
      const candidate = path.join(folder, name);
      if (candidate === filePath || !isRootDocument(readText(candidate) ?? '')) continue;
      const project = projectOf(candidate);
      if (project.files.has(filePath)) return project;
    }
    if (path.dirname(folder) === folder) break;
    folder = path.dirname(folder);
  }
  throw new InvalidInput(`cannot tell which file is the main document of ${filePath}: no file with \\documentclass in its folder or the ${SEARCH_LEVELS} above includes it. ` +
    'Add a first line to it: % !TEX root = <path of the main file>');
}
