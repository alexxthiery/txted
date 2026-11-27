// Inline comment syntax: parse, format, validate.
// Pure string code, no DOM and no CodeMirror: the browser bundle and the CLI both import it.
// Grammar and limits are specified in docs/comment-format.md.

/**
 * @typedef {{open: string, mid: string, close: string, balanced: boolean}} Syntax
 * A comment is written  open TEXT mid COMMENT close.
 * `balanced` turns on brace-aware scanning, needed when the delimiters are
 * LaTeX braces, e.g. \cmt{TEXT}{COMMENT}.
 *
 * @typedef {object} Comment
 * @property {number} from          start of the whole comment, delimiters included
 * @property {number} to            end of the whole comment
 * @property {number} textFrom      start of the commented text
 * @property {number} textTo
 * @property {number} commentFrom   start of the raw comment field
 * @property {number} commentTo
 * @property {string} text          the commented text
 * @property {string|null} tag      category tag, or null when untagged/unknown
 * @property {string} body          comment without its tag prefix
 */

const DELIMITERS = ['open', 'mid', 'close'];

// Whitespace in a configured delimiter is optional in the file, so "{{ " also
// matches "{{" and "]] }}" also matches "]]}}".
function delimiterSource(literal) {
  const escaped = literal
    .trim()
    .split(/\s+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s*');
  const lead = /^\s/.test(literal) ? '\\s*' : '';
  const trail = /\s$/.test(literal) ? '\\s*' : '';
  return lead + escaped + trail;
}

/** Turn a syntax into regexes. Throws if the syntax is malformed. */
export function compileSyntax(syntax) {
  if (!syntax || typeof syntax !== 'object') {
    throw new Error('comment syntax must be an object {open, mid, close, balanced}');
  }
  const compiled = { balanced: syntax.balanced };
  for (const name of DELIMITERS) {
    const literal = syntax[name];
    if (typeof literal !== 'string' || literal.trim() === '') {
      throw new Error(`comment syntax: "${name}" must be a non-empty string`);
    }
    compiled[name] = new RegExp(delimiterSource(literal), 'y');
  }
  if (typeof syntax.balanced !== 'boolean') {
    throw new Error('comment syntax: "balanced" must be true or false');
  }
  compiled.openSearch = new RegExp(compiled.open.source, 'g');
  return compiled;
}

function matchAt(regex, doc, index) {
  regex.lastIndex = index;
  const match = regex.exec(doc);
  return match ? index + match[0].length : -1;
}

// Scan forward from `pos` for `delimiter`.
// Returns {from, to} when found, {restart} when a nearer `open` shows that the
// current one was not a comment, or null when there is no comment here.
function findDelimiter(doc, pos, delimiter, syntax, restartOnOpen) {
  let depth = 0;
  for (let i = pos; i < doc.length; i++) {
    const ch = doc[i];
    if (syntax.balanced) {
      if (ch === '\\') { i++; continue; } // \{ \} \\ are not grouping braces
      if (depth === 0) {
        const end = matchAt(delimiter, doc, i);
        if (end !== -1) return { from: i, to: end };
      }
      if (ch === '{') depth++;
      else if (ch === '}' && --depth < 0) return null; // group closed before the delimiter
    } else {
      const end = matchAt(delimiter, doc, i);
      if (end !== -1) return { from: i, to: end };
      if (restartOnOpen && matchAt(syntax.open, doc, i) !== -1) return { restart: i };
    }
  }
  return null;
}

function splitTag(rawComment, tags) {
  const comment = rawComment.trim();
  for (const tag of tags) {
    if (comment.startsWith(tag + ':')) {
      return { tag, body: comment.slice(tag.length + 1).trim() };
    }
  }
  return { tag: null, body: comment };
}

/**
 * Find every comment in `doc`.
 * @param {string} doc
 * @param {Syntax} syntax
 * @param {string[]} tags  known category tags
 * @returns {Comment[]} in document order, never overlapping
 */
export function parseComments(doc, syntax, tags = []) {
  const s = compileSyntax(syntax);
  const comments = [];
  let pos = 0;
  while (pos < doc.length) {
    s.openSearch.lastIndex = pos;
    const open = s.openSearch.exec(doc);
    if (!open) break;
    const from = open.index;
    const textFrom = from + open[0].length;

    const mid = findDelimiter(doc, textFrom, s.mid, s, true);
    if (mid && mid.restart !== undefined) { pos = mid.restart; continue; }
    const close = mid && findDelimiter(doc, mid.to, s.close, s, false);
    if (!close) { pos = from + 1; continue; }

    comments.push({
      from,
      to: close.to,
      textFrom,
      textTo: mid.from,
      commentFrom: mid.to,
      commentTo: close.from,
      text: doc.slice(textFrom, mid.from),
      ...splitTag(doc.slice(mid.to, close.from), tags),
    });
    pos = close.to;
  }
  return comments;
}

/** The comment field as written in the file: "tag: body", or the body alone when untagged. */
export function commentFieldText(tag, body) {
  return tag ? `${tag}: ${body.trim()}`.trimEnd() : body.trim();
}

function countUnescaped(str, char) {
  let count = 0;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === '\\') i++;
    else if (str[i] === char) count++;
  }
  return count;
}

/**
 * Why this comment cannot be written, or null if it can.
 * The decisive check is a round trip: the formatted comment must parse back
 * to exactly the same text and comment.
 * @returns {string|null}
 */
export function commentProblem(text, tag, body, syntax) {
  if (text.trim() === '') return 'Select some text to comment on.';
  if (text !== text.trim()) return 'Commented text must not start or end with whitespace.';
  if (syntax.balanced) {
    // In LaTeX a bare % comments out the rest of the line, closing brace included.
    if (countUnescaped(body, '%') > 0) {
      return 'Write \\% instead of % in the comment: a bare % would break the LaTeX macro.';
    }
    // An odd number of $ means the macro would open in text and close in math, or the reverse.
    if (countUnescaped(text, '$') % 2 === 1) {
      return 'The selection starts or ends inside $...$ math. Select the whole formula, or only a part inside it.';
    }
  }
  const field = commentFieldText(tag, body);
  const written = syntax.open + text + syntax.mid + field + syntax.close;
  const parsed = parseComments(written, syntax);
  const intact =
    parsed.length === 1 &&
    parsed[0].from === 0 &&
    parsed[0].to === written.length &&
    parsed[0].text === text &&
    parsed[0].body === field;
  if (intact) return null;
  return syntax.balanced
    ? 'The selection or the comment has unbalanced braces { }, which would break the comment macro.'
    : `The selection or the comment contains a comment delimiter (${syntax.open.trim()}  ${syntax.mid.trim()}  ${syntax.close.trim()}).`;
}

/**
 * Text of a comment as it is written in the file.
 * Throws when the result would not parse back (see commentProblem).
 */
export function formatComment(text, tag, body, syntax) {
  const problem = commentProblem(text, tag, body, syntax);
  if (problem) throw new Error(problem);
  return syntax.open + text + syntax.mid + commentFieldText(tag, body) + syntax.close;
}
