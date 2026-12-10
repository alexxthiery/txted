// TeX math for markdown-it: $...$ inline, $$...$$ display, and the display
// environments of amsmath written without $$ (\begin{align} ...). Pure, no DOM.
// The rules only find the math; how it is drawn is the caller's `renderMath`.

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

// Block: a line starting with $$, up to a line ending with $$ (possibly the same line).
function blockMath(state, startLine, endLine, silent) {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false; // indented code
  const textOf = (line) => state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
  const first = textOf(startLine);
  if (!first.startsWith('$$')) return false;

  const lines = [first.slice(2)];
  let line = startLine;
  const closesOn = (text) => text.trimEnd().endsWith('$$');
  if (closesOn(lines[0]) && lines[0].trim().length > 2) {
    lines[0] = lines[0].trimEnd().slice(0, -2); // $$ x $$ on one line
  } else {
    for (line = startLine + 1; line < endLine && !closesOn(textOf(line)); line++) lines.push(textOf(line));
    if (line >= endLine) return false; // never closed: ordinary text
    lines.push(textOf(line).trimEnd().slice(0, -2));
  }
  if (silent) return true;

  const token = state.push('math_block', 'math', 0);
  token.block = true;
  token.content = lines.join('\n').trim();
  token.markup = '$$';
  token.map = [startLine, line + 1];
  state.line = line + 1;
  return true;
}

// The environments of amsmath that are a displayed formula by themselves.
const ENVIRONMENT = /^\\begin\{(equation|align|gather|alignat|multline|flalign|eqnarray)(\*?)\}/;

/**
 * An environment as it is given to the renderer: without a number and without labels.
 * Each formula is typeset alone, so every numbered one would be number (1); KaTeX does not know \label.
 */
function unnumbered(tex, name) {
  return tex.replace(/\\label\{[^{}]*\}/g, '').replace(`\\begin{${name}}`, `\\begin{${name}*}`).replace(new RegExp(`\\\\end\\{${name}\\}\\s*$`), `\\end{${name}*}`);
}

// Block: \begin{align} ... \end{align} written without $$, as Pandoc reads it. The closing line must end with the \end,
// and no line in between may be blank. `unseen` (a global RegExp, or null) matches what the caller put into the text
// that is not part of it: the environment is found behind it, and its token carries it in front of the TeX.
function blockEnvironment(state, startLine, endLine, silent, unseen) {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false; // indented code
  const first = state.src.charCodeAt(state.bMarks[startLine] + state.tShift[startLine]);
  if (first !== 0x5C /* \ */ && !(unseen && first > 0x7F)) return false; // the usual case, decided without copying the line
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
  const kept = [];
  for (let i = startLine; i <= line; i++) {
    lines.push(textOf(i));
    if (unseen) kept.push(...(written(i).match(unseen) ?? []));
  }
  const token = state.push('math_block', 'math', 0);
  token.block = true;
  token.content = kept.join('') + unnumbered(lines.join('\n').trimEnd(), opening[1]);
  token.markup = opening[0];
  token.map = [startLine, line + 1];
  state.line = line + 1;
  return true;
}

/**
 * markdown-it plugin.
 * @param {object} md  a MarkdownIt instance
 * @param {(tex: string, display: boolean) => string} renderMath  returns HTML
 * @param {RegExp|null} [unseen]  global: what the caller put into the text that is not part of it (see blockEnvironment)
 */
export function mathPlugin(md, renderMath, unseen = null) {
  md.inline.ruler.before('escape', 'math_inline', inlineMath);
  // `alt`: display math may start right after a line of text, without a blank line.
  md.block.ruler.before('fence', 'math_block', blockMath, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  md.block.ruler.before('fence', 'math_environment', (state, startLine, endLine, silent) => blockEnvironment(state, startLine, endLine, silent, unseen), { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  md.renderer.rules.math_inline = (tokens, index) => renderMath(tokens[index].content, tokens[index].markup === '$$');
  md.renderer.rules.math_block = (tokens, index) => `<div class="pv-math">${renderMath(tokens[index].content, true)}</div>\n`;
}
