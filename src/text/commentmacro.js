// The line by which a LaTeX file defines its comment macro. Pure text, no DOM
// and no CodeMirror.
//
// A comment is written \cmt{TEXT}{COMMENT}, and TeX stops at a macro nobody
// defined. The preview of txted defines it by itself; any other build of the
// paper (latexmk in a terminal, Overleaf, a script) needs a definition in the
// paper. So a file gets this line with a comment, unless the macro is defined
// already, in the file or in another file of the paper:
//   \providecommand{\cmt}[2]{#1}% txted: the paper builds with comments in it
// It prints the text and drops the comment, and leaves alone a definition the
// paper has (in a style file, say). It goes with the last comment of the file.
// The line is specified in docs/comment-format.md.

import { definedCommands } from './texproject.js';
import { texTop, lineRemoval } from './filesyntax.js';

const SAID = 'txted: the paper builds with comments in it';

/**
 * The name of the macro that comments are written with, without its backslash.
 * null for a syntax that is not a macro of two arguments: nothing can define it.
 */
export function macroName(syntax) {
  const name = /^\\([A-Za-z]+)\{$/.exec(syntax.open)?.[1];
  return name && syntax.balanced && syntax.mid === '}{' && syntax.close === '}' ? name : null;
}

/** The line that defines the macro `name`. */
export const definitionLine = (name) => `\\providecommand{\\${name}}[2]{#1}% ${SAID}`;

/** Where the line that txted wrote for `name` is in a text: {from, to}, or null. A definition written by hand is not it. */
export function locateDefinition(text, name) {
  const match = new RegExp(`^\\\\providecommand\\{\\\\${name}\\}\\[2\\]\\{#1\\}%[ \\t]*txted\\b.*$`, 'm').exec(text);
  return match ? { from: match.index, to: match.index + match[0].length } : null;
}

/**
 * Whether a file with comments in `syntax` must get the line: the syntax is a macro, and nothing defines it.
 * @param {string} text  the file
 * @param {import('./comments.js').Syntax} syntax
 * @param {string[]} [elsewhere]  the commands that the other files of the paper define, without backslash
 */
export function needsDefinition(text, syntax, elsewhere = []) {
  const name = macroName(syntax);
  return name !== null && !elsewhere.includes(name) && !definedCommands(text).has(name);
}

// The line that holds \begin{document}, when no % stands before it.
const BEGIN_DOCUMENT = /^(?:[^%\\\n]|\\.)*?\\begin\{document\}.*$/m;

/**
 * The change that adds the line. In a file with \begin{document}, right after it: the preamble of a
 * subfile is not read when the paper is built from its main file, and a definition that stood before
 * the packages of the paper would make a \newcommand of the same name in one of them fail. In any other
 * file at the top, after the leading comment lines, as the syntax line.
 * @returns {{from: number, insert: string}}
 */
export function definitionInsertion(text, name) {
  const begin = BEGIN_DOCUMENT.exec(text);
  if (begin) return { from: begin.index + begin[0].length, insert: `\n${definitionLine(name)}` };
  const from = texTop(text);
  const newLine = from > 0 && text[from - 1] !== '\n' ? '\n' : '';
  return { from, insert: `${newLine}${definitionLine(name)}\n` };
}

/** The change that takes the line of `syntax` out of a file, if txted wrote one: none or one. */
export function definitionRemoval(text, syntax) {
  const name = macroName(syntax);
  const line = name && locateDefinition(text, name);
  return line ? [lineRemoval(text, line)] : [];
}

/**
 * What becomes of the line when every comment of a file is rewritten from one syntax to another:
 * it defines the new macro instead, goes when the new syntax is no macro, comes when nothing defines the new macro.
 * @param {import('./comments.js').Syntax} before
 * @param {import('./comments.js').Syntax} after
 * @param {string[]} [elsewhere]  see needsDefinition
 * @returns {{from: number, to?: number, insert: string}[]} none or one change
 */
export function definitionConversion(text, before, after, elsewhere = []) {
  const name = macroName(after);
  const old = macroName(before) && locateDefinition(text, macroName(before));
  if (old) return name ? [{ from: old.from, to: old.to, insert: definitionLine(name) }] : [lineRemoval(text, old)];
  return needsDefinition(text, after, elsewhere) ? [definitionInsertion(text, name)] : [];
}
