// Which comment syntax a file uses. Pure text, no DOM and no CodeMirror.
//
// The syntax is a setting of each machine, so a file written with another
// one would be unreadable elsewhere. A file therefore says its syntax itself
// when it is not the default, in one line that neither Markdown nor TeX prints:
//   <!-- txted comments: <<TEXT || COMMENT>> -->
//   % txted comments (matched braces): \note{TEXT}{COMMENT}
// A file is read with, in this order: the syntax of its line; the default
// syntax, if the file has comments in it; the setting of this machine, if the
// file has comments in it; the syntax of the paper it is a file of; the setting.
// So a file that has comments keeps its syntax whatever the setting becomes.
// A file that has none is written as the other files of its paper are, because
// the preamble of a paper defines one comment macro; else as the setting says.
// The line is specified in docs/comment-format.md.

import { parseComments, commentProblem, formatComment } from './comments.js';

/** The syntax of a new installation, per file type. A file in this syntax needs no line. */
export const DEFAULT_SYNTAX = Object.freeze({
  md: Object.freeze({ open: '{{ ', mid: ' [[', close: ']] }}', balanced: false }),
  tex: Object.freeze({ open: '\\cmt{', mid: '}{', close: '}', balanced: true }),
});

const BALANCED = ' (matched braces)';
// Anything that starts like the line is taken for one: a line that cannot be read is reported, not skipped.
const START = { md: /^<!--[ \t]*txted comments\b.*$/gm, tex: /^%[ \t]*txted comments\b.*$/gm };
const FORM = {
  md: /^<!--[ \t]*txted comments( \(matched braces\))?: (.*) -->[ \t]*$/,
  tex: /^%[ \t]*txted comments( \(matched braces\))?: (.*)$/,
};

export const sameSyntax = (a, b) => a.open === b.open && a.mid === b.mid && a.close === b.close && a.balanced === b.balanced;

/** A syntax as people read it: `\cmt{TEXT}{COMMENT}`. */
export const syntaxExample = (syntax) => `${syntax.open}TEXT${syntax.mid}COMMENT${syntax.close}`;

/** The line by which a file of this type says that its comments are written in `syntax`. */
export function syntaxLine(syntax, type) {
  const said = `txted comments${syntax.balanced ? BALANCED : ''}: ${syntaxExample(syntax)}`;
  return type === 'tex' ? `% ${said}` : `<!-- ${said} -->`;
}

/** Whether `pos` is inside a fenced code block of a Markdown text: a line shown as an example is not the line. */
function insideFence(text, pos) {
  let fence = null;
  for (const [, mark, rest] of text.slice(0, pos).matchAll(/^ {0,3}(`{3,}|~{3,})(.*)$/gm)) {
    if (!fence) fence = mark;
    else if (mark[0] === fence[0] && mark.length >= fence.length && rest.trim() === '') fence = null;
  }
  return fence !== null;
}

const lineNumber = (text, pos) => text.slice(0, pos).split('\n').length;

/** The syntax written in the body of a line, or why it is none. */
function syntaxOf(body, balanced) {
  const text = body.indexOf('TEXT');
  const comment = text === -1 ? -1 : body.indexOf('COMMENT', text + 4);
  if (comment === -1) return { problem: 'it must show a comment on the words TEXT and COMMENT' };
  const syntax = { open: body.slice(0, text), mid: body.slice(text + 4, comment), close: body.slice(comment + 7), balanced };
  if ([syntax.open, syntax.mid, syntax.close].some((part) => part.trim() === '')) return { problem: 'something must stand before TEXT, between TEXT and COMMENT, and after COMMENT' };
  if (commentProblem('sample text', 'sample comment', syntax)) return { problem: 'a comment written this way cannot be read back' };
  return { syntax };
}

/**
 * The syntax line of a text: {from, to, syntax}, or {problem} when the first line that starts like one cannot be read, or null.
 */
function locate(text, type) {
  for (const match of text.matchAll(START[type])) {
    if (type === 'md' && insideFence(text, match.index)) continue;
    const form = FORM[type].exec(match[0]);
    const found = form ? syntaxOf(form[2], form[1] !== undefined) : { problem: `it must look like  ${syntaxLine(DEFAULT_SYNTAX[type], type)}` };
    if (found.problem) return { problem: `Line ${lineNumber(text, match.index)} says how comments are written in this file, but cannot be read: ${found.problem}.` };
    return { from: match.index, to: match.index + match[0].length, syntax: found.syntax };
  }
  return null;
}

// The example in the line has the shape of a comment. Blanked, it is none, and every position stays where it was.
const blank = (text, { from, to }) => text.slice(0, from) + ' '.repeat(to - from) + text.slice(to);

/** The text without its syntax line (spaces in its place): what a parser of comments must be given. */
export function withoutSyntaxLine(text, type) {
  const line = locate(text, type);
  return line?.syntax ? blank(text, line) : text;
}

/**
 * Why a syntax cannot be said in a syntax line, or null when it can. A setting that
 * could not be written into a file would produce files nobody else can read.
 */
export function declarationProblem(syntax, type) {
  const back = locate(syntaxLine(syntax, type), type);
  const hidden = type === 'md' && [syntax.open, syntax.mid, syntax.close].some((part) => part.includes('-->'));
  if (back?.syntax && sameSyntax(back.syntax, syntax) && !hidden) return null;
  return `must be on one line, without the words TEXT and COMMENT${type === 'md' ? ' and without -->' : ''}: a file says its syntax in a line that shows a comment on these two words`;
}

/**
 * The comments of a file, and the syntax they were read with.
 * @param {string} text
 * @param {'md'|'tex'} type
 * @param {import('./comments.js').Syntax} setting  the syntax set on this machine for the type
 * @param {import('./comments.js').Syntax|null} [paper]  the syntax of the paper the file belongs to (see sharedSyntax), if any
 * @returns {{syntax: import('./comments.js').Syntax, source: 'line'|'default'|'setting'|'paper', line: {from: number, to: number}|null, problem: string|null, comments: import('./comments.js').Comment[]}}
 *   `source`: what decided the syntax; `line`: where the syntax line is; `problem`: why a line that is there was not used.
 */
export function readComments(text, type, setting, paper = null) {
  const line = locate(text, type);
  if (line?.syntax) {
    return { syntax: line.syntax, source: 'line', line: { from: line.from, to: line.to }, problem: null, comments: parseComments(blank(text, line), line.syntax) };
  }
  const problem = line?.problem ?? null;
  const standard = DEFAULT_SYNTAX[type];
  // Comments that are there decide: those of the default syntax first, which need no line.
  for (const [source, syntax] of sameSyntax(setting, standard) ? [['setting', setting]] : [['default', standard], ['setting', setting]]) {
    const comments = parseComments(text, syntax);
    if (comments.length) return { syntax, source, line: null, problem, comments };
  }
  if (paper) return { syntax: paper, source: 'paper', line: null, problem, comments: parseComments(text, paper) };
  return { syntax: setting, source: 'setting', line: null, problem, comments: [] };
}

/**
 * The syntax the files of a paper share: that of the first of them, in the order the paper
 * reads, that has comments. null when none has: the paper has no syntax yet.
 * @param {string[]} texts  the text of each file
 * @param {import('./comments.js').Syntax} setting
 * @returns {import('./comments.js').Syntax|null}
 */
export function sharedSyntax(texts, type, setting) {
  for (const text of texts) {
    const read = readComments(text, type, setting);
    if (read.comments.length) return read.syntax;
  }
  return null;
}

/** Whether a file read as `read` must say its syntax and does not: it has none of the default kind and no line. */
export const needsLine = (read, type) => read.line === null && !sameSyntax(read.syntax, DEFAULT_SYNTAX[type]);

/** Where the leading comment lines of a LaTeX text end: what txted adds at the top of a file goes there. */
export function texTop(text) {
  let from = 0;
  while (text[from] === '%') {
    const end = text.indexOf('\n', from);
    from = end === -1 ? text.length : end + 1;
  }
  return from;
}

/**
 * The change that adds the syntax line: at the top, after what must stay first
 * (the front matter of a Markdown file, the leading comment lines of a LaTeX
 * file, which hold "% !TEX" directives).
 * @returns {{from: number, insert: string}}
 */
export function lineInsertion(text, type, syntax) {
  const from = type === 'tex' ? texTop(text) : /^---[ \t]*\n[\s\S]*?\n(?:---|\.\.\.)[ \t]*(?:\n|$)/.exec(text)?.[0].length ?? 0;
  const newLine = from > 0 && text[from - 1] !== '\n' ? '\n' : '';
  return { from, insert: `${newLine}${syntaxLine(syntax, type)}\n` };
}

/** The change that takes the syntax line out again, with its line break. */
export const lineRemoval = (text, line) => ({ from: line.from, to: text[line.to] === '\n' ? line.to + 1 : line.to, insert: '' });

/**
 * The changes that rewrite every comment of a file in another syntax, and make its syntax line say so
 * (no line for the default syntax, nor for a file without comments).
 * @param {ReturnType<typeof readComments>} read  the file as read now
 * @param {import('./comments.js').Syntax} target
 * @returns {{changes: {from: number, to?: number, insert: string}[]}|{problem: string}}
 */
export function conversion(text, type, read, target) {
  const changes = [];
  for (const comment of read.comments) {
    // Hand-written comments may have spaces around the text; they stay outside the new comment.
    const inner = comment.text.trim();
    const lead = comment.text.slice(0, comment.text.length - comment.text.trimStart().length);
    const trail = comment.text.slice(comment.text.trimEnd().length);
    const problem = commentProblem(inner, comment.body, target);
    if (problem) return { problem: `The comment on line ${lineNumber(text, comment.from)} cannot be written as ${syntaxExample(target)}. ${problem}` };
    changes.push({ from: comment.from, to: comment.to, insert: lead + formatComment(inner, comment.body, target) + trail });
  }
  const wanted = read.comments.length > 0 && !sameSyntax(target, DEFAULT_SYNTAX[type]);
  if (read.line && wanted) changes.push({ from: read.line.from, to: read.line.to, insert: syntaxLine(target, type) });
  else if (read.line) changes.push(lineRemoval(text, read.line));
  else if (wanted) changes.push(lineInsertion(text, type, target));
  return { changes };
}
