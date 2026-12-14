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
import { includesOf, subfileMain, definedCommands } from '../src/text/texproject.js';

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
function paperFiles(home, filePath, describe, { drafts = true } = {}) {
  const { root, files } = findProject(filePath);
  const setting = loadConfig(home).syntax.tex;
  const sources = sourcesOf(files, drafts ? home : null);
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
  return paperFiles(home, filePath, (read, text) => {
    const ends = lineCounter(text);
    // `lastLine`: the line the comment ends on, for the notes beside the PDF, which mark all of the commented text.
    const comments = commentList(text, read.comments).map((item, index) => ({ ...item, lastLine: ends(read.comments[index].to) }));
    return { comments, ...(read.problem ? { problem: read.problem } : {}) };
  });
}

/** For positions asked in rising order: the 1-based line of each. */
function lineCounter(text) {
  let line = 1;
  let scanned = 0;
  return (position) => {
    for (; scanned < position; scanned++) if (text[scanned] === '\n') line++;
    return line;
  };
}

/**
 * The comments of the paper that run over several lines, per file, as {first, last} lines (1-based), for
 * comments written as a macro. TeX reads the text of such a comment whole, as an argument, and records all of it
 * under the line the comment ends on: a lookup in the PDF for any of these lines must ask for the last one.
 * Files as on disk, which is what TeX read.
 * @returns {Map<string, {first: number, last: number}[]>}  keyed by absolute path
 */
export function commentSpans(home, filePath) {
  const { files } = paperFiles(home, filePath, (read, text) => {
    const lineOf = lineCounter(text);
    const spans = read.syntax.balanced ? read.comments.map((comment) => ({ first: lineOf(comment.from), last: lineOf(comment.to) })) : [];
    return { spans: spans.filter((span) => span.last > span.first) };
  }, { drafts: false });
  return new Map(files.map((file) => [file.path, file.spans]));
}

/**
 * The comment syntax of the paper that `filePath` belongs to (see sharedSyntax): a file of the paper that
 * has no comments is read and written with it. null when the paper has no comments, or the file is in no paper.
 * @param {string} filePath  absolute
 * @param {import('../src/text/comments.js').Syntax} setting  the LaTeX syntax set on this machine
 * @param {string|null} [home]  state directory: with it, unsaved work counts, as in the editor; without, only what is on disk
 */
export function paperSyntax(filePath, setting, home = null) {
  const project = paperOf(filePath);
  return project && sharedSyntax(sourcesOf(project.files, home).map((source) => source.text), 'tex', setting);
}

/** The paper that `filePath` belongs to (see findProject), or null for a file in no paper. */
function paperOf(filePath) {
  try {
    const project = findProject(filePath);
    // A subfile is a document of its own, with the preamble of the main file it names: that paper decides.
    const main = subfileMain(readDocument(project.root).content);
    const named = main && path.resolve(path.dirname(project.root), main);
    return named && fs.existsSync(named) ? findProject(named) : project; // a main file that is not there: TeX reports it
  } catch (error) {
    if (!(error instanceof InvalidInput)) throw error;
    return null;
  }
}

/**
 * The commands that the other files of the paper of `filePath` define, without backslash, sorted: a file
 * whose comment macro is among them needs no definition of its own (src/text/commentmacro.js).
 * Empty for a file in no paper. Unsaved work counts, as in the editor.
 * @returns {string[]}
 */
export function paperCommands(filePath, home) {
  const project = paperOf(filePath);
  if (!project) return [];
  const others = sourcesOf(project.files, home).filter((source) => source.path !== filePath);
  return [...new Set(others.flatMap((source) => [...definedCommands(source.text)]))].sort();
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
