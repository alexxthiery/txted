// The headings of a document, for the outline panel. Pure, no DOM.
// A light line scan, not a full parse: it runs on every edit, also when the
// preview is closed, and LaTeX has no parser here at all.

import { parseComments } from './comments.js';
import { frontMatter } from './frontmatter.js';
import { trailingAttributes } from './mdattrs.js';

/**
 * @typedef {{level: number, title: string, line: number}} Heading
 * level: 1-6 for Markdown; for LaTeX part 0, chapter 1, section 2, ... paragraph 5.
 * line: 0-based source line of the heading.
 */

/** `text` with every comment replaced by the text it comments on. */
function withoutComments(text, syntax) {
  let out = '';
  let pos = 0;
  for (const c of parseComments(text, syntax)) {
    out += text.slice(pos, c.from) + text.slice(c.textFrom, c.textTo);
    pos = c.to;
  }
  return out + text.slice(pos);
}

const tidy = (title) => title.replace(/\s+/g, ' ').trim();

function markdownOutline(lines, syntax) {
  // A title as it reads: no comment markup, no label comment, no attributes ({#id}), no emphasis marks.
  const clean = (raw) => tidy(trailingAttributes(withoutComments(raw, syntax).replace(/<!--.*?-->/g, '')).text.replace(/\*+|`/g, ''));
  const headings = [];
  let fence = null; // the ``` or ~~~ that opened the code block we are in
  let math = false; // inside a $$ ... $$ block
  const start = frontMatter(lines)?.end ?? 0; // the closing --- of a header of settings is not an underline
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    const fenceMark = line.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (fenceMark && fenceMark[0] === fence[0] && fenceMark.length >= fence.length && line.trim() === fenceMark) fence = null;
      continue;
    }
    if (fenceMark) { fence = fenceMark; continue; }
    if (math) {
      if (line.trimEnd().endsWith('$$')) math = false;
      continue;
    }
    if (line.trimStart().startsWith('$$')) {
      const rest = line.trimStart().slice(2);
      if (!(rest.trimEnd().endsWith('$$') && rest.trim().length > 2)) math = true; // not closed on the same line
      continue;
    }

    const atx = line.match(/^ {0,3}(#{1,6})[ \t]+(.*?)[ \t]*#*[ \t]*$/);
    if (atx) {
      if (clean(atx[2])) headings.push({ level: atx[1].length, title: clean(atx[2]), line: i });
      continue;
    }
    // "Title" underlined by === or ---; after a blank line, --- is a rule instead.
    const underline = line.match(/^ {0,3}(=+|-+)[ \t]*$/);
    const above = lines[i - 1];
    if (underline && i > start && above.trim() !== '' && !/^ {0,3}([-*+>#|]|\d+[.)])/.test(above) && !/^( {4}|\t)/.test(above)) {
      if (clean(above)) headings.push({ level: underline[1][0] === '=' ? 1 : 2, title: clean(above), line: i - 1 });
    }
  }
  return headings;
}

const TEX_LEVELS = { part: 0, chapter: 1, section: 2, subsection: 3, subsubsection: 4, paragraph: 5 };
const TEX_HEADING = /\\(part|chapter|section|subsection|subsubsection|paragraph)\*?\s*(?:\[[^\]]*\])?\s*\{/g;

/** Index just after the brace group that starts at `open` (a "{"), or -1 if it does not close in `text`. */
function groupEnd(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return i + 1;
  }
  return -1;
}

function texOutline(lines, syntax) {
  const headings = [];
  lines.forEach((raw, i) => {
    const line = raw.replace(/(^|[^\\])%.*$/, '$1'); // drop a comment at the end of the line
    for (const match of line.matchAll(TEX_HEADING)) {
      const open = match.index + match[0].length - 1;
      const end = groupEnd(line, open);
      if (end === -1) continue; // a title that runs over several lines is left out
      const title = tidy(withoutComments(line.slice(open + 1, end - 1), syntax));
      if (title) headings.push({ level: TEX_LEVELS[match[1]], title, line: i });
    }
  });
  return headings;
}

/**
 * @param {string} text
 * @param {'md'|'tex'} type   file type, see filetypes.js
 * @param {import('./comments.js').Syntax} syntax  comment syntax of that file type
 * @returns {Heading[]} in document order
 */
export function outline(text, type, syntax) {
  const lines = text.split('\n');
  return type === 'tex' ? texOutline(lines, syntax) : markdownOutline(lines, syntax);
}

/** Index of the heading whose section holds source line `line`; -1 before the first heading. */
export function headingAtLine(headings, line) {
  let found = -1;
  for (let i = 0; i < headings.length && headings[i].line <= line; i++) found = i;
  return found;
}

/**
 * The outline of a paper made of several files, in the order it reads: a file
 * pulled in by \input contributes its headings at the place of that line.
 * @param {string} root  path of the main file
 * @param {(path: string) => {headings: {level: number, title: string, line: number}[], includes: {path: string, line: number}[]} | undefined} structureOf
 *   what a file holds; undefined for a file that is not known
 * @param {{path: string, line: number}} [cursor]  a place in one of the files
 * @returns {{entries: {path: string, level: number, title: string, line: number}[], current: number}}
 *   `current`: index of the last heading read before the cursor, -1 when there is none
 */
export function paperOutline(root, structureOf, cursor) {
  const entries = [];
  const open = new Set(); // files being read: one that pulls itself in is read once
  let current = -1;
  const read = (path) => {
    const structure = structureOf(path);
    if (!structure || open.has(path)) return;
    open.add(path);
    const items = [...structure.headings.map((heading) => ({ ...heading, heading: true })), ...structure.includes]
      .sort((a, b) => a.line - b.line);
    let passed = path !== cursor?.path;
    for (const item of items) {
      // The cursor is before this item: on an \input line it is before what that file brings in.
      if (!passed && (item.line > cursor.line || (!item.heading && item.line === cursor.line))) {
        current = entries.length - 1;
        passed = true;
      }
      if (item.heading) entries.push({ path, level: item.level, title: item.title, line: item.line });
      else read(item.path);
    }
    if (!passed) current = entries.length - 1;
    open.delete(path);
  };
  read(root);
  return { entries, current };
}
