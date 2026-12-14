// TeX math for markdown-it: $...$ inline, $$...$$ display, and the display
// environments of amsmath written without $$ (\begin{align} ...). Pure, no DOM.
// The rules only find the math; how it is drawn is the caller's `renderMath`.
//
// The caller may have put marks into the text that are not part of it (`unseen`,
// a global RegExp). A displayed formula is found behind them, and its token says
// which stood before its first delimiter and which after its last (`meta`); those
// between the two stay in the TeX.

// Inline: $x$ or $$x$$ inside a line of text.
function inlineMath(state, silent) {
  const { src, pos, posMax } = state;
  if (src.charCodeAt(pos) !== 0x24 /* $ */) return false;
  const fence = src.charCodeAt(pos + 1) === 0x24 ? '$$' : '$';
  const start = pos + fence.length;
  // As in pandoc, "$5 and $6" is not math: no space right after the opening
  // $, none right before the closing one, and no digit right after it.
  if (start >= posMax || (fence === '$' && /\s/.test(src[start]))) return false;

  let end = start;
  for (;;) {
    end = src.indexOf(fence, end);
    if (end === -1 || end >= posMax) return false;
    let backslashes = 0;
    while (src[end - 1 - backslashes] === '\\') backslashes++;
    if (backslashes % 2 === 0) break; // not an escaped \$
    end++;
  }
  if (end === start) return false;
  if (fence === '$' && (/\s/.test(src[end - 1]) || /\d/.test(src[end + 1] ?? ''))) return false;

  if (!silent) {
    const token = state.push('math_inline', 'math', 0);
    token.content = src.slice(start, end);
    token.markup = fence;
  }
  state.pos = end + fence.length;
  return true;
}

/** The first character of a line that can start a displayed formula: `first`, or a mark that may stand before it. */
const mayStart = (state, line, first, unseen) => {
  const code = state.src.charCodeAt(state.bMarks[line] + state.tShift[line]);
  return code === first || (unseen !== null && code > 0x7F);
};

// Block: a line starting with $$, up to a line ending with $$ (possibly the same line).
function blockMath(state, startLine, endLine, silent, unseen) {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false; // indented code
  if (!mayStart(state, startLine, 0x24 /* $ */, unseen)) return false; // the usual case, decided without copying the line
  const textOf = (line) => state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
  const seen = unseen ? (text) => text.replace(unseen, '') : (text) => text;
  const first = textOf(startLine);
  const opens = first.indexOf('$$');
  if (opens === -1 || seen(first.slice(0, opens)).trim() !== '') return false;

  const lines = [first.slice(opens + 2)];
  let line = startLine;
  const closesOn = (text) => seen(text).trimEnd().endsWith('$$');
  if (!(closesOn(lines[0]) && seen(lines[0]).trim().length > 2)) { // not $$ x $$ on one line
    for (line = startLine + 1; line < endLine && !closesOn(textOf(line)); line++) lines.push(textOf(line));
    if (line >= endLine) return false; // never closed: ordinary text
    lines.push(textOf(line));
  }
  if (silent) return true;

  const last = lines.pop();
  const closes = last.lastIndexOf('$$');
  lines.push(last.slice(0, closes));
  const token = state.push('math_block', 'math', 0);
  token.block = true;
  token.content = lines.join('\n').trim();
  token.markup = '$$';
  token.meta = { before: first.slice(0, opens).trim(), after: last.slice(closes + 2).trim() };
  token.map = [startLine, line + 1];
  state.line = line + 1;
  return true;
}

// The environments of amsmath that are a displayed formula by themselves.
export const ENVIRONMENTS = 'equation|align|gather|alignat|multline|flalign|eqnarray';
const ENVIRONMENT = new RegExp(`^\\\\begin\\{(${ENVIRONMENTS})(\\*?)\\}`);

/**
 * An environment as it is given to the renderer: without a number and without labels.
 * Each formula is typeset alone, so every numbered one would be number (1); KaTeX does not know \label.
 */
function unnumbered(tex, name) {
  return tex.replace(/\\label\{[^{}]*\}/g, '').replace(`\\begin{${name}}`, `\\begin{${name}*}`).replace(new RegExp(`\\\\end\\{${name}\\}\\s*$`), `\\end{${name}*}`);
}

// Block: \begin{align} ... \end{align} written without $$, as Pandoc reads it. The closing line must end with the \end,
// and no line in between may be blank. The marks between \begin and \end are carried in front of the TeX.
function blockEnvironment(state, startLine, endLine, silent, unseen) {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false; // indented code
  if (!mayStart(state, startLine, 0x5C /* \ */, unseen)) return false; // the usual case, decided without copying the line
  const written = (line) => state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
  // Without it a line may start with the spaces that stood between it and the text.
  const textOf = unseen ? (line) => written(line).replace(unseen, '').trimStart() : written;
  const opening = ENVIRONMENT.exec(textOf(startLine));
  if (!opening) return false;
  const closing = `\\end{${opening[1]}${opening[2]}}`;
  let line = startLine;
  while (!textOf(line).trimEnd().endsWith(closing)) {
    // Never closed: ordinary text. A blank line ends the search, as it ends the environment in TeX:
    // a \begin being typed must not take everything down to the next formula with it.
    if (++line >= endLine || textOf(line).trim() === '') return false;
  }
  if (silent) return true;

  const lines = [];
  for (let i = startLine; i <= line; i++) lines.push(textOf(i));
  // What was written, cut where the environment starts and where it ends.
  const all = [];
  for (let i = startLine; i <= line; i++) all.push(written(i));
  const whole = all.join('\n');
  const begins = whole.indexOf('\\');
  const ends = whole.lastIndexOf('}') + 1;
  const marks = (text) => (unseen ? (text.match(unseen) ?? []).join('') : '');
  const token = state.push('math_block', 'math', 0);
  token.block = true;
  token.content = marks(whole.slice(begins, ends)) + unnumbered(lines.join('\n').trimEnd(), opening[1]);
  token.markup = opening[0];
  token.meta = { before: marks(whole.slice(0, begins)), after: marks(whole.slice(ends)) };
  token.map = [startLine, line + 1];
  state.line = line + 1;
  return true;
}

/**
 * markdown-it plugin.
 * @param {object} md  a MarkdownIt instance
 * @param {(tex: string, display: boolean, outside?: {before: string, after: string}) => string} renderMath  returns HTML;
 *   `outside`: the marks that stood before and after a displayed formula
 * @param {RegExp|null} [unseen]  global: what the caller put into the text that is not part of it
 */
export function mathPlugin(md, renderMath, unseen = null) {
  md.inline.ruler.before('escape', 'math_inline', inlineMath);
  // `alt`: display math may start right after a line of text, without a blank line.
  md.block.ruler.before('fence', 'math_block', (state, startLine, endLine, silent) => blockMath(state, startLine, endLine, silent, unseen), { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  md.block.ruler.before('fence', 'math_environment', (state, startLine, endLine, silent) => blockEnvironment(state, startLine, endLine, silent, unseen), { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  md.renderer.rules.math_inline = (tokens, index) => renderMath(tokens[index].content, tokens[index].markup === '$$');
  md.renderer.rules.math_block = (tokens, index) => `<div class="pv-math">${renderMath(tokens[index].content, true, tokens[index].meta)}</div>\n`;
}
