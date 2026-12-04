// Markdown preview as data: text in, a list of rendered blocks out. Pure, no DOM.
//
// A block is {from, to, key, part, first, html}:
//   from, to  source lines [from, to), 0-based, the block was rendered from
//   key       equal keys mean equal html (used to redraw only what changed)
//   part      true for one item of a list: lists are cut into their items, so
//             that editing a long list redraws one item, not the whole list
//   first     true for the first item of its list: where a list begins
//   html      produced when first read, then kept: a long document costs
//             only its parse until a block is actually shown. It does not
//             depend on where the block sits; nested parts carry
//             data-l="<line offset inside the block>"
//
// What is shown: Markdown, TeX math, the user's comments as highlighted text
// followed by a note. HTML in the document is shown as text and never run;
// HTML comments (used as labels) are hidden.

import MarkdownIt from 'markdown-it';
import katex from 'katex';
import { parseComments } from './comments.js';
import { withoutSyntaxLine } from './filesyntax.js';
import { mathPlugin } from './mdmath.js';

// Comments are replaced by markers before Markdown is parsed, so that the
// commented text is still rendered as Markdown; the markers become tags in
// the finished HTML. Private-use characters cannot occur in normal text.
const OPEN = ''; // OPEN k END  starts the text of comment k
const CLOSE = ''; // CLOSE k END ends it
const END = '';
const FILL = ''; // keeps a line from becoming blank
const MARKER = /([])(\d+)/g;
const ANY_MARK = /[]\d+|/g;

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const katexMath = (tex, display) => katex.renderToString(tex, { displayMode: display, throwOnError: false });

// The line breaks of a removed stretch of text, each followed by a filler:
// the lines below keep their numbers and the paragraph is not cut in two.
const keepLines = (removed) => removed.replace(/[^\n]+/g, '').replace(/\n/g, '\n' + FILL);

/** Replace every comment by "OPEN k END text CLOSE k END"; returns the new source and the comment of each k. */
function markComments(written, syntax) {
  const text = withoutSyntaxLine(written, 'md'); // the example in a syntax line has the shape of a comment and is none
  const comments = parseComments(text, syntax);
  let source = '';
  let pos = 0;
  comments.forEach((c, k) => {
    source += text.slice(pos, c.from) + keepLines(text.slice(c.from, c.textFrom)) +
      OPEN + k + END + text.slice(c.textFrom, c.textTo) + CLOSE + k + END + keepLines(text.slice(c.textTo, c.to));
    pos = c.to;
  });
  return { source: source + text.slice(pos), notes: comments.map((c) => c.body.replace(/\s+/g, ' ')) };
}

// Inline rule: an HTML comment produces nothing. (Inside code it is not reached, so it stays visible there.)
function hideHtmlComment(state, silent) {
  if (!state.src.startsWith('<!--', state.pos)) return false;
  const end = state.src.indexOf('-->', state.pos + 4);
  if (end === -1 || end + 3 > state.posMax) return false;
  if (!silent) state.push('html_comment', '', 0);
  state.pos = end + 3;
  return true;
}

/** Top-level pieces of a token list: an open...close run, or a single token such as a code fence. */
function* topLevelGroups(tokens) {
  let start = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.level !== 0 || token.nesting === 1) continue;
    yield tokens.slice(start, i + 1);
    start = i + 1;
  }
}

/**
 * The pieces a document is drawn in: {tokens, map, part, first}. A list gives one
 * piece per item, each wrapped in its own <ul> or <ol start=n>; everything
 * else is one piece per top-level block.
 */
function* pieces(tokens) {
  for (const group of topLevelGroups(tokens)) {
    const open = group[0];
    if (open.type !== 'bullet_list_open' && open.type !== 'ordered_list_open') {
      yield { tokens: group, map: open.map, part: '', first: false };
      continue;
    }
    let number = Number(open.attrGet('start') ?? 1);
    let itemStart = 1;
    for (let i = 1; i < group.length - 1; i++) {
      if (group[i].level !== 1 || group[i].type !== 'list_item_close') continue;
      const item = group.slice(itemStart, i + 1);
      // A copy of the list's opening tag for this item alone, numbered from the item's own number.
      const wrapper = Object.assign(Object.create(Object.getPrototypeOf(open)), open, {
        map: null,
        attrs: open.type === 'ordered_list_open' && number !== 1 ? [['start', String(number)]] : null,
      });
      const first = itemStart === 1;
      yield { tokens: [wrapper, ...item, group.at(-1)], map: item[0].map, part: `${open.tag}${number}${first ? ' first' : ''}`, first };
      itemStart = i + 1;
      number++;
    }
  }
}

/** A paragraph that shows nothing, e.g. one that held only a label comment. Decided from the tokens, without rendering. */
function isInvisible(group) {
  if (group.length !== 3 || group[0].type !== 'paragraph_open') return false;
  return group[1].children.every((child) => child.type === 'html_comment' || child.type === 'softbreak' ||
    (child.type === 'text' && child.content.replace(ANY_MARK, '').trim() === ''));
}

/** Turn markers into tags. Markers that ended up inside a tag (an attribute) are dropped. */
function finish(html, notes) {
  return html.replace(/<[^>]*>|[^<]+/g, (part) => {
    if (part[0] === '<') return part.replace(ANY_MARK, '');
    return part
      .replace(MARKER, (marker, kind, k) => (kind === OPEN
        ? `<mark class="pv-cmt" data-cmt="${k}">`
        : `</mark><span class="pv-note" data-cmt="${k}">${escapeHtml(notes[k])}</span>`))
      .replaceAll(FILL, '');
  });
}

/**
 * @param {object} [options]
 * @param {(tex: string, display: boolean) => string} [options.renderMath]  HTML for a formula; KaTeX by default
 * @param {(src: string) => string} [options.imageUrl]  the address to load a picture from, given the one written; unchanged by default
 * @returns {{render: (text: string, syntax: import('./comments.js').Syntax) => object[]}}
 */
export function createMarkdownRenderer({ renderMath = katexMath, imageUrl = (src) => src } = {}) {
  const md = new MarkdownIt(); // default options: HTML in the source is escaped, unsafe links are not linked
  // A formula never sees the markers: those inside it are moved around it,
  // so a comment on part of a formula highlights the whole formula.
  mathPlugin(md, (tex, display) => {
    const opening = tex.match(/\d+/g) ?? [];
    const closing = tex.match(/\d+/g) ?? [];
    return opening.join('') + renderMath(tex.replace(ANY_MARK, ''), display) + closing.join('');
  });
  md.inline.ruler.before('text', 'html_comment', hideHtmlComment);
  md.renderer.rules.html_comment = () => '';
  const drawImage = md.renderer.rules.image;
  md.renderer.rules.image = (tokens, index, ...rest) => {
    const written = tokens[index].attrGet('src');
    tokens[index].attrSet('src', imageUrl(written));
    const html = drawImage(tokens, index, ...rest);
    tokens[index].attrSet('src', written); // the token is as it was: rendering it again gives the same
    return html;
  };

  let cache = new Map(); // key -> html already produced, for the blocks of the last render
  let references = '';

  return {
    render(text, syntax) {
      const { source, notes } = markComments(text, syntax);
      const env = {};
      const tokens = md.parse(source, env);
      // Reference links are the one way a block depends on another one.
      const defined = JSON.stringify(env.references ?? {});
      if (defined !== references) cache = new Map();
      references = defined;

      const lines = source.split('\n');
      const used = new Map();
      const blocks = [];
      for (const { tokens: group, map, part, first } of pieces(tokens)) {
        if (!map || isInvisible(group)) continue;
        const from = map[0];
        let to = map[1];
        while (to > from + 1 && lines[to - 1].trim() === '') to--; // a range may include the blank line after it
        const slice = lines.slice(from, to).join('\n');
        // What the html depends on besides the slice is part of the key: the notes, and an item's list type and number.
        const key = slice + '\u0000' + part + '\u0000' + [...slice.matchAll(MARKER)].map((m) => notes[m[2]]).join('\u0000');
        if (cache.has(key)) used.set(key, cache.get(key));
        blocks.push({
          from,
          to,
          key,
          part: part !== '',
          first,
          get html() {
            if (!used.has(key)) {
              for (const token of group) {
                if (token.map && token.nesting === 1) token.attrSet('data-l', String(token.map[0] - from));
              }
              used.set(key, finish(md.renderer.render(group, md.options, env), notes));
            }
            return used.get(key);
          },
        });
      }
      cache = used;
      return blocks;
    },
  };
}
