// A LaTeX paper as a whole: every file the main document pulls in, in the
// order the paper reads, with its comments or its structure. The Comments and
// Outline panels show one file otherwise, which is nothing at all for a main
// file made of \\input lines.
// A file with unsaved work is read from its draft: that is what opening it shows.

import path from 'node:path';
import { findProject } from './texroot.js';
import { readDocument } from './files.js';
import { readDraft } from './drafts.js';
import { loadConfig } from './config.js';
import { InvalidInput } from './errors.js';
import { listComments } from '../src/text/comments.js';
import { outline } from '../src/text/outline.js';
import { includesOf } from '../src/text/texproject.js';

/**
 * The LaTeX source files of the paper that `filePath` belongs to, each with what `describe(text, folder)`
 * returns; `folder` is the folder of the main file, from which TeX resolves every \\input.
 * @throws {InvalidInput} when the file has no main document (see findProject)
 */
function paperFiles(home, filePath, describe) {
  const { root, files } = findProject(filePath);
  const sources = [...files].filter((file) => !file.endsWith('.bib'));
  return {
    root,
    files: sources.map((file) => {
      const entry = { path: file, name: path.relative(path.dirname(root), file), draft: false };
      try {
        const draft = readDraft(home, file);
        entry.draft = draft !== null;
        Object.assign(entry, describe(draft ? draft.content : readDocument(file).content, path.dirname(root)));
      } catch (error) {
        if (!(error instanceof InvalidInput)) throw error;
        Object.assign(entry, describe('', path.dirname(root)), { problem: error.message }); // one unreadable file must not hide the others
      }
      return entry;
    }),
  };
}

/**
 * The comments of every file of the paper.
 * @param {string} home      state directory (settings, drafts)
 * @param {string} filePath  a file of the paper, absolute
 * @returns {{root: string, files: {path: string, name: string, draft: boolean, comments: {line: number, text: string, comment: string}[], problem?: string}[]}}
 *   `name` is relative to the main file's folder; `problem` says why a file could not be read.
 */
export function projectComments(home, filePath) {
  const syntax = loadConfig(home).syntax.tex;
  return paperFiles(home, filePath, (text) => ({ comments: listComments(text, syntax) }));
}

/**
 * The structure of every file of the paper: its headings, and the lines where
 * it pulls in other files. `paperOutline` in src/text/outline.js puts them in reading order.
 * @returns {{root: string, files: {path: string, name: string, draft: boolean, headings: {level: number, title: string, line: number}[], includes: {path: string, line: number}[], problem?: string}[]}}
 *   lines are 0-based; `includes` hold absolute paths.
 */
export function projectStructure(home, filePath) {
  const syntax = loadConfig(home).syntax.tex;
  return paperFiles(home, filePath, (text, folder) => ({
    headings: outline(text, 'tex', syntax),
    includes: includesOf(text).filter((include) => include.kind !== 'bib').map((include) => ({ path: path.resolve(folder, include.file), line: include.line })),
  }));
}
