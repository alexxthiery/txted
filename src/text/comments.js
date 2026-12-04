// Inline comment syntax: parse, format, validate.
// Pure string code, no DOM and no CodeMirror: the browser bundle and the CLI both import it.
// Grammar and limits are specified in docs/comment-format.md.

/**
 * @typedef {{open: string, mid: string, close: string, balanced: boolean}} Syntax
 * A comment is written  open TEXT mid COMMENT close.
 * `balanced` means the delimiters are LaTeX braces, e.g. \cmt{TEXT}{COMMENT}:
 * braces are matched in pairs, and the LaTeX-specific write checks apply.
 *
 * @typedef {object} Comment
 * @property {number} from          start of the whole comment, delimiters included
 * @property {number} to            end of the whole comment
 * @property {number} textFrom      start of the commented text
 * @property {number} textTo
 * @property {number} commentFrom   start of the raw comment field
 * @property {number} commentTo
 * @property {string} text          the commented text
 * @property {string} body          the comment, without surrounding whitespace
 */

const DELIMITERS = ['open', 'mid', 'close'];

// Whitespace in a configured delimiter is optional in the file, so "{{ " also
// matches "{{" and "]] }}" also matches "]]}}".
// LaTeX allows spaces and line breaks before the "{" of an argument, so a
// balanced "}{" also matches "} {" and "\cmt{" also matches "\cmt {".
function delimiterSource(literal, balanced) {
  let escaped = literal
    .trim()
    .split(/\s+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s*');
  if (balanced) escaped = escaped.replace(/(?<=.)\\\{/g, '\\s*\\{');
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
    compiled[name] = new RegExp(delimiterSource(literal, syntax.balanced === true), 'y');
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
// Returns {from, to} when found, or null when there is no comment here.
// Without brace matching, meeting another `open` first means the earlier one
// was not a comment (templating, math such as e^{{-x}}): returns {restart} so
// the caller resumes there. This also keeps parsing linear in the text length.
function findDelimiter(doc, pos, delimiter, syntax) {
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
      if (matchAt(syntax.open, doc, i) !== -1) return { restart: i };
    }
  }
  return null;
}

/**
 * Find every comment in `doc`.
 * @param {string} doc
 * @param {Syntax} syntax
 * @returns {Comment[]} in document order, never overlapping
 */
export function parseComments(doc, syntax) {
  const s = compileSyntax(syntax);
  const comments = [];
  let pos = 0;
  while (pos < doc.length) {
    s.openSearch.lastIndex = pos;
    const open = s.openSearch.exec(doc);
    if (!open) break;
    const from = open.index;
    const textFrom = from + open[0].length;

    const mid = findDelimiter(doc, textFrom, s.mid, s);
    const close = mid && mid.restart === undefined ? findDelimiter(doc, mid.to, s.close, s) : mid;
    if (!close) { pos = from + 1; continue; }
    if (close.restart !== undefined) { pos = close.restart; continue; }

    comments.push({
      from,
      to: close.to,
      textFrom,
      textTo: mid.from,
      commentFrom: mid.to,
      commentTo: close.from,
      text: doc.slice(textFrom, mid.from),
      body: doc.slice(mid.to, close.from).trim(),
    });
    pos = close.to;
  }
  return comments;
}

/**
 * Comments as plain data for other programs.
 * @returns {{line: number, text: string, comment: string}[]} `line` is the
 *   1-based line on which the commented text starts
 */
export function listComments(doc, syntax) {
  return commentList(doc, parseComments(doc, syntax));
}

/** The same for comments already parsed from `doc`, in document order. */
export function commentList(doc, comments) {
  let line = 1;
  let scanned = 0;
  return comments.map((c) => {
    for (; scanned < c.textFrom; scanned++) if (doc[scanned] === '\n') line++;
    return { line, text: c.text, comment: c.body };
  });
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
export function commentProblem(text, body, syntax) {
  if (text.trim() === '') return 'Select some text to comment on.';
  if (body.trim() === '') return 'Type a comment first.';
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
  const written = syntax.open + text + syntax.mid + body.trim() + syntax.close;
  const parsed = parseComments(written, syntax);
  const intact =
    parsed.length === 1 &&
    parsed[0].from === 0 &&
    parsed[0].to === written.length &&
    parsed[0].text === text &&
    parsed[0].body === body.trim();
  if (intact) return null;
  return syntax.balanced
    ? 'The selection or the comment has unbalanced braces { }, which would break the comment macro.'
    : `The selection or the comment contains a comment delimiter (${syntax.open.trim()}  ${syntax.mid.trim()}  ${syntax.close.trim()}).`;
}

/**
 * Text of a comment as it is written in the file.
 * Throws when the result would not parse back (see commentProblem).
 */
export function formatComment(text, body, syntax) {
  const problem = commentProblem(text, body, syntax);
  if (problem) throw new Error(problem);
  return syntax.open + text + syntax.mid + body.trim() + syntax.close;
}
