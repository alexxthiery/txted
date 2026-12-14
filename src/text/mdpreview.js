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
// followed by a note, and what a paper written for Pandoc adds: the header of
// settings as a title block (frontmatter.js), boxes, attributes (mdpandoc.js).
// HTML in the document is shown as text and never run; HTML comments (used as
// labels) are hidden.
//
// `drawnAlone` answers where places of a block's source are in its drawing:
// what mdselect.js needs to turn a selection in the preview into source text.

import MarkdownIt from 'markdown-it';
import katex from 'katex';
import { parseComments } from './comments.js';
import { withoutSyntaxLine } from './filesyntax.js';
import { frontMatter } from './frontmatter.js';
import { mathPlugin } from './mdmath.js';
import { pandocPlugin, identifiersOf, isRawTex } from './mdpandoc.js';

// Comments are replaced by markers before Markdown is parsed, so that the
// commented text is still rendered as Markdown; the markers become tags in
// the finished HTML. Private-use characters cannot occur in normal text.
const OPEN = ''; // OPEN k END  starts the text of comment k
const CLOSE = ''; // CLOSE k END ends it
const END = '';
const FILL = ''; // keeps a line from becoming blank
const PLACE = ''; // PLACE k END stands at the k-th place asked about (drawnAlone)
const MARKER = /([])(\d+)/g;
const ANY_MARK = /[]\d+|/g;
const PLACE_MARK = /(\d+)/g;

const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const katexMath = (tex, display) => katex.renderToString(tex, { displayMode: display, throwOnError: false });

// The line breaks of a removed stretch of text, each followed by a filler:
// the lines below keep their numbers and the paragraph is not cut in two.
const keepLines = (removed) => removed.replace(/[^\n]+/g, '').replace(/\n/g, '\n' + FILL);

/**
 * Replace every comment by "OPEN k END text CLOSE k END"; returns the new source and the comment of each k.
 * `places` (offsets in `written`, ascending) each get "PLACE k END", but for those in the delimiters or the note of a comment.
 */
function markComments(written, syntax, places = []) {
  const text = withoutSyntaxLine(written, 'md'); // the example in a syntax line has the shape of a comment and is none
  const comments = parseComments(text, syntax);
  let next = 0; // the first place not passed yet
  /** text[from, to], both ends included, with its places. */
  const kept = (from, to) => {
    while (next < places.length && places[next] < from) next++;
    let out = '';
    let pos = from;
    for (; next < places.length && places[next] <= to; next++) {
      out += text.slice(pos, places[next]) + PLACE + next + END;
      pos = places[next];
    }
    return out + text.slice(pos, to);
  };
  let source = '';
  let pos = 0;
  comments.forEach((c, k) => {
    source += kept(pos, c.from) + keepLines(text.slice(c.from, c.textFrom)) +
      OPEN + k + END + kept(c.textFrom, c.textTo) + CLOSE + k + END + keepLines(text.slice(c.textTo, c.to));
    pos = c.to;
  });
  return { source: source + kept(pos, text.length), notes: comments.map((c) => c.body.replace(/\s+/g, ' ')) };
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

/** A paragraph that shows nothing: one that held only a label comment, or only TeX commands. Decided from the tokens, without rendering. */
function isInvisible(group) {
  if (group.length !== 3 || group[0].type !== 'paragraph_open') return false;
  return isRawTex(group[1].content) || group[1].children.every((child) => child.type === 'html_comment' || child.type === 'softbreak' ||
    (child.type === 'text' && child.content.replace(ANY_MARK, '').trim() === ''));
}

/** Whether a piece is the caption of the table that follows it: a paragraph that starts with "**Table 1.**", after its label comment if it has one. */
function isCaption(piece, next) {
  return piece.part === '' && piece.tokens[0].type === 'paragraph_open' && next?.tokens[0].type === 'table_open' &&
    /^(?:\s*<!--.*?-->)*\s*\*\*Table\b/s.test(piece.tokens[1].content.replace(ANY_MARK, ''));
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
 * The title block a header of settings is drawn as.
 * @param {ReturnType<typeof frontMatter>['fields']} fields
 * @param {(text: string) => string} inline  HTML for a line of Markdown
 */
function titleBlock(fields, inline) {
  const part = (tag, name, between) => (fields[name]
    ? `<${tag}${name === 'title' ? '' : ` class="pv-${name}"`} data-l="${fields[name].line}">${fields[name].lines.map(inline).join(between)}</${tag}>`
    : '');
  return `<header class="pv-title">${part('h1', 'title', '<br>')}${part('p', 'subtitle', '<br>')}${part('p', 'author', ', ')}${part('p', 'date', '<br>')}</header>\n`;
}

/**
 * @param {object} [options]
 * @param {(tex: string, display: boolean) => string} [options.renderMath]  HTML for a formula; KaTeX by default
 * @param {(src: string) => string} [options.imageUrl]  the address to load a picture from, given the one written; unchanged by default
 * @returns {{render: (text: string, syntax: import('./comments.js').Syntax) => object[], lineOf: (id: string) => number|null,
 *   drawnAlone: (source: string, syntax: import('./comments.js').Syntax, places?: number[]) => string}}
 *   `lineOf`: the source line (0-based) of the place that carries an identifier ({#id}) in the text rendered last; null when none does.
 *   `drawnAlone`: the HTML of `source`, the lines of one block of the text rendered last, read by themselves (a long document
 *   is not read again), with <i data-at="k"></i> where the k-th of `places` (offsets in `source`, ascending) is in what is
 *   drawn. A place that is in no drawn text (inside a formula, in an address) has no element.
 */
export function createMarkdownRenderer({ renderMath = katexMath, imageUrl = (src) => src } = {}) {
  const md = new MarkdownIt(); // default options: HTML in the source is escaped, unsafe links are not linked
  // A formula never sees the markers: those of comments inside it are moved around it, so a comment on part of
  // a formula highlights the whole formula. A place inside it is in no drawn text; those around a displayed one stay.
  mathPlugin(md, (tex, display, outside = { before: '', after: '' }) => {
    const opening = tex.match(/\d+/g) ?? [];
    const closing = tex.match(/\d+/g) ?? [];
    // Trimmed again: a mark at an end of the TeX kept the line break next to it.
    return outside.before + opening.join('') + renderMath(tex.replace(ANY_MARK, '').trim(), display) + closing.join('') + outside.after;
  }, ANY_MARK);
  pandocPlugin(md);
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
  let anchors = new Map(); // identifier -> source line, for the text rendered last

  let linked = {}; // what the reference links of the text rendered last lead to

  /** A text as Markdown reads it, its comments (and `places`) replaced by marks. `env`: what markdown-it knows beforehand. */
  function read(text, syntax, places, env = {}) {
    const { source: marked, notes } = markComments(text, syntax, places);
    const lines = marked.split('\n');
    // The header of settings is not Markdown: blank lines stand in for it, so the lines below keep their numbers.
    const header = frontMatter(lines);
    const source = header ? '\n'.repeat(header.end) + lines.slice(header.end).join('\n') : marked;
    return { lines, notes, header, env, tokens: md.parse(source, env) };
  }

  return {
    lineOf: (id) => anchors.get(id) ?? null,
    drawnAlone(source, syntax, places = []) {
      const { notes, env, tokens } = read(source, syntax, places, { references: { ...linked } });
      return finish(md.renderer.render(tokens, md.options, env), notes).replace(PLACE_MARK, '<i data-at="$1"></i>');
    },
    render(text, syntax) {
      const { lines, notes, header, env, tokens } = read(text, syntax);
      linked = env.references ?? {};
      // Reference links are the one way a block depends on another one.
      const defined = JSON.stringify(env.references ?? {});
      if (defined !== references) cache = new Map();
      references = defined;

      const used = new Map();
      /** The block of lines [from, to), whose html `draw` produces when it is first asked for. `kind`: see the key. */
      const block = (from, to, part, first, draw, kind = '') => {
        const slice = lines.slice(from, to).join('\n');
        // What the html depends on besides the slice is part of the key: the notes, an item's list type and number, being a caption.
        const key = slice + '\u0000' + part + kind + '\u0000' + [...slice.matchAll(MARKER)].map((m) => notes[m[2]]).join('\u0000');
        if (cache.has(key)) used.set(key, cache.get(key));
        return {
          from,
          to,
          key,
          part: part !== '',
          first,
          get html() {
            if (!used.has(key)) used.set(key, finish(draw(), notes));
            return used.get(key);
          },
        };
      };

      const blocks = [];
      if (header && Object.keys(header.fields).length > 0) {
        blocks.push(block(0, header.end, '', false, () => titleBlock(header.fields, (value) => md.renderInline(value, env))));
      }
      anchors = new Map();
      const all = [...pieces(tokens)];
      for (const [index, piece] of all.entries()) {
        const { tokens: group, map, part, first } = piece;
        if (!map || isInvisible(group)) continue;
        const caption = isCaption(piece, all[index + 1]);
        if (caption) group[0].attrSet('class', 'pv-caption');
        const from = map[0];
        let to = map[1];
        while (to > from + 1 && lines[to - 1].trim() === '') to--; // a range may include the blank line after it
        for (const token of group) {
          for (const id of identifiersOf(token)) {
            if (!anchors.has(id)) anchors.set(id, token.map?.[0] ?? from); // the first place that carries a name is the one
          }
        }
        blocks.push(block(from, to, part, first, () => {
          for (const token of group) {
            if (token.map && token.nesting === 1) token.attrSet('data-l', String(token.map[0] - from));
          }
          return md.renderer.render(group, md.options, env);
        }, caption ? 'caption' : ''));
      }
      cache = used;
      return blocks;
    },
  };
}
