// A LaTeX paper as a whole: every file the main document pulls in, in the
// order the paper reads, with its comments or its structure. The Comments and
// Outline panels show one file otherwise, which is nothing at all for a main
// file made of \\input lines.
// A file with unsaved work is read from its draft: that is what opening it shows.
// Each file is read with its own comment syntax, and a file that has no
// comments with the syntax of the paper (src/text/filesyntax.js).

import fs from 'node:fs';
import path from 'node:path';
import { findProject } from './texroot.js';
import { readDocument } from './files.js';
import { readDraft } from './drafts.js';
import { loadConfig } from './config.js';
import { InvalidInput } from './errors.js';
import { commentList } from '../src/text/comments.js';
import { readComments, sharedSyntax, sameSyntax } from '../src/text/filesyntax.js';
import { outline } from '../src/text/outline.js';
import { includesOf, subfileMain } from '../src/text/texproject.js';

/**
 * The LaTeX source files among `files` (see findProject), each with its text, in the order the paper reads.
 * With `home`, a file with unsaved work has the text of its draft; without, every file is as on disk.
 * A file that cannot be read has an empty text and a `problem`: it must not hide the others.
 * @returns {{path: string, text: string, draft: boolean, problem?: string}[]}
 */
function sourcesOf(files, home = null) {
  return [...files].filter((file) => !file.endsWith('.bib')).map((file) => {
    const source = { path: file, text: '', draft: false };
    try {
      const draft = home === null ? null : readDraft(home, file);
      source.draft = draft !== null;
      source.text = draft ? draft.content : readDocument(file).content;
    } catch (error) {
      if (!(error instanceof InvalidInput)) throw error;
      source.problem = error.message;
    }
    return source;
  });
}

/**
 * The files of the paper that `filePath` belongs to, each with what `describe(read, text, folder)` returns:
 * `read` is the file as readComments reads it in this paper, and `folder` the folder of the main file,
 * from which TeX resolves every \\input.
 * @throws {InvalidInput} when the file has no main document (see findProject)
 */
function paperFiles(home, filePath, describe) {
  const { root, files } = findProject(filePath);
  const setting = loadConfig(home).syntax.tex;
  const sources = sourcesOf(files, home);
  const paper = sharedSyntax(sources.map((source) => source.text), 'tex', setting);
  return {
    root,
    files: sources.map(({ path: file, text, draft, problem }) => ({
      path: file,
      name: path.relative(path.dirname(root), file),
      draft,
      ...describe(readComments(text, 'tex', setting, paper), text, path.dirname(root)),
      ...(problem ? { problem } : {}),
    })),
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
  return paperFiles(home, filePath, (read, text) => ({ comments: commentList(text, read.comments), ...(read.problem ? { problem: read.problem } : {}) }));
}

/**
 * The comment syntax of the paper that `filePath` belongs to (see sharedSyntax): a file of the paper that
 * has no comments is read and written with it. null when the paper has no comments, or the file is in no paper.
 * @param {string} filePath  absolute
 * @param {import('../src/text/comments.js').Syntax} setting  the LaTeX syntax set on this machine
 * @param {string|null} [home]  state directory: with it, unsaved work counts, as in the editor; without, only what is on disk
 */
export function paperSyntax(filePath, setting, home = null) {
  let project;
  try {
    project = findProject(filePath);
    // A subfile is a document of its own, with the preamble of the main file it names: that paper decides.
    const main = subfileMain(readDocument(project.root).content);
    const named = main && path.resolve(path.dirname(project.root), main);
    if (named && fs.existsSync(named)) project = findProject(named); // a main file that is not there: TeX reports it
  } catch (error) {
    if (!(error instanceof InvalidInput)) throw error;
    return null; // a file in no paper
  }
  return sharedSyntax(sourcesOf(project.files, home).map((source) => source.text), 'tex', setting);
}

/**
 * The comment syntaxes in use in the files of a paper as they are on disk, the
 * setting of this machine first: what a build must know to color commented text.
 * @param {Iterable<string>} files  absolute paths (see findProject)
 * @param {import('../src/text/comments.js').Syntax} setting
 */
export function commentSyntaxes(files, setting) {
  const texts = sourcesOf(files).map((source) => source.text); // a file that is not text counts for nothing: TeX says what is wrong with it
  const paper = sharedSyntax(texts, 'tex', setting);
  const found = [setting];
  for (const text of texts) {
    const read = readComments(text, 'tex', setting, paper);
    if (read.comments.length && !found.some((syntax) => sameSyntax(syntax, read.syntax))) found.push(read.syntax);
  }
  return found;
}

/**
 * The structure of every file of the paper: its headings, and the lines where
 * it pulls in other files. `paperOutline` in src/text/outline.js puts them in reading order.
 * @returns {{root: string, files: {path: string, name: string, draft: boolean, headings: {level: number, title: string, line: number}[], includes: {path: string, line: number}[], problem?: string}[]}}
 *   lines are 0-based; `includes` hold absolute paths.
 */
export function projectStructure(home, filePath) {
  return paperFiles(home, filePath, (read, text, folder) => ({
    headings: outline(text, 'tex', read.syntax),
    includes: includesOf(text).filter((include) => include.kind !== 'bib').map((include) => ({ path: path.resolve(folder, include.file), line: include.line })),
  }));
}
