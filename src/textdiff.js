// Smallest single replacement between two texts, and what it does to line
// numbers. Pure, no DOM.

/**
 * The one edit that turns `oldText` into `newText`: replace [from, to) of
 * `oldText` by `insert`. Null when the texts are equal.
 * Used to apply a new version of a document without touching the parts that
 * did not change, so cursor, scroll position and undo history stay meaningful.
 * @returns {{from: number, to: number, insert: string}|null}
 */
export function changedRange(oldText, newText) {
  if (oldText === newText) return null;
  const limit = Math.min(oldText.length, newText.length);
  let from = 0;
  while (from < limit && oldText.charCodeAt(from) === newText.charCodeAt(from)) from++;
  let oldEnd = oldText.length;
  let newEnd = newText.length;
  while (oldEnd > from && newEnd > from && oldText.charCodeAt(oldEnd - 1) === newText.charCodeAt(newEnd - 1)) {
    oldEnd--;
    newEnd--;
  }
  return { from, to: oldEnd, insert: newText.slice(from, newEnd) };
}

function countLines(text, from, to) {
  let count = 0;
  for (let index = text.indexOf('\n', from); index !== -1 && index < to; index = text.indexOf('\n', index + 1)) count++;
  return count;
}

/** Line numbers of `text`, whose part [from, to) is replaced by `otherLines` line breaks, in the other text. */
function mapper(text, from, to, otherLines) {
  const first = countLines(text, 0, from); // line where the replaced part starts
  const own = countLines(text, from, to);
  const atLineStart = (offset) => offset === 0 || text[offset - 1] === '\n';
  return (line) => {
    if (line > first + own || (line === first + own && atLineStart(to))) return line + otherLines - own; // starts after the part
    if (line < first || (line === first && !atLineStart(from))) return line; // starts before it
    return first + Math.min(line - first, otherLines); // starts inside it: the nearest line of what replaced it
  };
}

/**
 * Where the lines of one version of a text are in another version (0-based).
 * Exact for lines outside the changed part; a line inside it maps to a line of
 * what replaced it.
 * Used to look up a place in something built from the saved file (a PDF) while
 * the editor holds unsaved edits.
 * @returns {{toNew: (line: number) => number, toOld: (line: number) => number}}
 */
export function lineMap(oldText, newText) {
  const range = changedRange(oldText, newText);
  if (!range) return { toNew: (line) => line, toOld: (line) => line };
  const newTo = range.from + range.insert.length;
  return {
    toNew: mapper(oldText, range.from, range.to, countLines(newText, range.from, newTo)),
    toOld: mapper(newText, range.from, newTo, countLines(oldText, range.from, range.to)),
  };
}
