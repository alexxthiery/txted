// What Pandoc's Markdown has beyond plain Markdown, for markdown-it: fenced
// divs, attributes after a heading, bracketed spans, dashes, and lines of raw
// TeX. Pure, no DOM. (TeX math is mdmath.js; the header of settings, frontmatter.js.)
//
// An identifier ({#name}) is kept on its token as `meta.id`, never written
// into the HTML: the page has identifiers of its own.

import { parseAttributes, trailingAttributes } from './mdattrs.js';

const lineText = (state, line) => state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);

// A div that is one of these says so in the title of its box, as amsthm prints it.
const NAMED = new Set(['theorem', 'lemma', 'proposition', 'corollary', 'definition', 'example', 'remark', 'proof', 'conjecture', 'claim', 'exercise', 'assumption', 'notation']);

/** The attributes on the line that opens a div ("::: {.note title="x"}" or "::: note"), or null for any other line. */
function divOpening(text) {
  const found = /^:{3,}[ \t]*(?:\{([^{}]*)\}|([\w-]+))[ \t]*:*[ \t]*$/.exec(text);
  if (!found) return null;
  return found[2] ? { id: null, classes: [found[2]], values: {} } : parseAttributes(found[1]);
}
const closesDiv = (text) => /^:{3,}[ \t]*$/.test(text);

/** The title of the box a div is drawn as, in Markdown; '' when it has none. */
function boxTitle({ classes, values }) {
  const name = classes.find((item) => NAMED.has(item.toLowerCase()));
  const kind = name ? name[0].toUpperCase() + name.slice(1).toLowerCase() : '';
  const title = values.title ?? '';
  return kind && title ? `${kind} (${title})` : kind || title;
}

// Block: "::: {attributes}" up to the ":::" that closes it; what is between is Markdown.
function fencedDiv(state, startLine, endLine, silent) {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false; // indented code
  if (state.src.charCodeAt(state.bMarks[startLine] + state.tShift[startLine]) !== 0x3A /* : */) return false;
  const attributes = divOpening(lineText(state, startLine));
  if (!attributes) return false;
  let depth = 1;
  let line = startLine;
  while (depth > 0 && ++line < endLine) {
    const text = lineText(state, line);
    if (closesDiv(text)) depth--;
    else if (divOpening(text)) depth++;
  }
  if (depth > 0) return false; // never closed: ordinary text
  if (silent) return true;

  const title = boxTitle(attributes);
  const open = state.push('div_open', 'div', 1);
  open.block = true;
  open.map = [startLine, line + 1];
  open.meta = { id: attributes.id };
  // Only a div with a title is set apart; class names are the document's, so they get a prefix and plain characters.
  if (title) open.attrSet('class', ['pv-box', ...attributes.classes.filter((item) => /^[\w-]+$/.test(item)).map((item) => `pv-box-${item}`)].join(' '));
  if (title) {
    state.push('paragraph_open', 'p', 1).attrSet('class', 'pv-box-title');
    const inline = state.push('inline', '', 0);
    inline.content = title;
    inline.map = [startLine, startLine + 1];
    inline.children = [];
    state.push('paragraph_close', 'p', -1);
  }
  const { parentType, lineMax } = state;
  state.parentType = 'div';
  state.lineMax = line;
  state.md.block.tokenize(state, startLine + 1, line);
  state.parentType = parentType;
  state.lineMax = lineMax;
  state.push('div_close', 'div', -1).block = true;
  state.line = line + 1;
  return true;
}

// Core, before the titles are read as Markdown: "## Title {#id .class}" is the title "Title".
function headingAttributes(state) {
  const { tokens } = state;
  for (let i = 0; i + 1 < tokens.length; i++) {
    if (tokens[i].type !== 'heading_open' || !tokens[i + 1].content.endsWith('}')) continue;
    const { text, attributes } = trailingAttributes(tokens[i + 1].content);
    if (!attributes) continue;
    tokens[i + 1].content = text;
    tokens[i].meta = { id: attributes.id };
  }
}

// Inline: "[text]{attributes}" is the text; an empty one, "[]{#name}", only names a place.
function bracketedSpan(state, silent) {
  const start = state.pos;
  if (state.src.charCodeAt(start) !== 0x5B /* [ */) return false;
  const labelEnd = state.md.helpers.parseLinkLabel(state, start, false);
  if (labelEnd < 0 || state.src.charCodeAt(labelEnd + 1) !== 0x7B /* { */) return false;
  const close = state.src.indexOf('}', labelEnd + 2);
  if (close === -1 || close >= state.posMax) return false;
  const attributes = parseAttributes(state.src.slice(labelEnd + 2, close));
  if (!attributes) return false;
  if (!silent) {
    state.push('span_open', 'span', 1).meta = { id: attributes.id };
    const { posMax } = state;
    state.pos = start + 1;
    state.posMax = labelEnd;
    state.md.inline.tokenize(state);
    state.posMax = posMax;
    state.push('span_close', 'span', -1);
  }
  state.pos = close + 1;
  return true;
}

// Core, on the finished text: "--" is an en dash and "---" an em dash. Code and math are other tokens.
function dashes(state) {
  for (const token of state.tokens) {
    if (token.type !== 'inline' || !token.content.includes('--')) continue;
    for (const child of token.children) {
      if (child.type === 'text' && child.content.includes('--')) {
        child.content = child.content.replace(/-+/g, (run) => (run.length === 2 ? '\u2013' : run.length === 3 ? '\u2014' : run));
      }
    }
  }
}

/**
 * Whether a paragraph is TeX commands alone, one per line ("\appendix", "\vspace{1em}"):
 * Pandoc passes such a paragraph to LaTeX and shows nothing of it elsewhere.
 * @param {string} text  the source of the paragraph
 */
export const isRawTex = (text) => text[0] === '\\' && text.split('\n').every((line) => /^\s*\\[A-Za-z@]+\*?(?:[ \t]*(?:\[[^\]]*\]|\{[^{}]*\}))*\s*$/.test(line));

const NONE = Object.freeze([]);

/**
 * The identifiers a token gives to its place: its own, and those of the spans in its text.
 * @param {object} token  a markdown-it token
 * @returns {string[]}
 */
export function identifiersOf(token) {
  if (token.type === 'inline') return token.content.includes(']{') ? token.children.filter((child) => child.meta?.id).map((child) => child.meta.id) : NONE;
  return token.meta?.id ? [token.meta.id] : NONE;
}

/** markdown-it plugin. */
export function pandocPlugin(md) {
  md.block.ruler.before('fence', 'fenced_div', fencedDiv, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  md.core.ruler.before('inline', 'heading_attributes', headingAttributes);
  md.core.ruler.after('inline', 'dashes', dashes);
  md.inline.ruler.before('link', 'bracketed_span', bracketedSpan);
}
