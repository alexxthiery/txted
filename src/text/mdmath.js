// TeX math for markdown-it: $...$ inline, $$...$$ display. Pure, no DOM.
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

/**
 * markdown-it plugin.
 * @param {object} md  a MarkdownIt instance
 * @param {(tex: string, display: boolean) => string} renderMath  returns HTML
 */
export function mathPlugin(md, renderMath) {
  md.inline.ruler.before('escape', 'math_inline', inlineMath);
  // `alt`: display math may start right after a line of text, without a blank line.
  md.block.ruler.before('fence', 'math_block', blockMath, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });
  md.renderer.rules.math_inline = (tokens, index) => renderMath(tokens[index].content, tokens[index].markup === '$$');
  md.renderer.rules.math_block = (tokens, index) => `<div class="pv-math">${renderMath(tokens[index].content, true)}</div>\n`;
}
