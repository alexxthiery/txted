// Smallest single replacement between two texts, and where the lines of one
// are in the other. Pure, no DOM.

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

// Past this many lines added and removed between two unsaved edits, the lines between them are no longer told apart.
const MAX_EDITS = 200;

/**
 * Where two lists of lines differ: the parts [oldFrom, oldTo) of `a` that are [newFrom, newTo) in `b`, in order,
 * every line outside them being the same in both. The shortest such list (Myers), or one part for
 * everything between the first and the last difference when there are more than MAX_EDITS of them.
 */
function differences(a, b) {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const n = a.length - head - tail;
  const m = b.length - head - tail;
  if (n === 0 && m === 0) return [];
  const whole = [{ oldFrom: head, oldTo: head + n, newFrom: head, newTo: head + m }];
  const max = Math.min(n + m, MAX_EDITS);
  // reach[k + max]: how far along `a` a path with d edits gets on diagonal k (x - y = k).
  const reach = new Int32Array(2 * max + 2);
  const trace = [];
  for (let d = 0; d <= max; d++) {
    trace.push(reach.slice());
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && reach[k - 1 + max] < reach[k + 1 + max]);
      let x = down ? reach[k + 1 + max] : reach[k - 1 + max] + 1;
      let y = x - k;
      while (x < n && y < m && a[head + x] === b[head + y]) { x++; y++; }
      reach[k + max] = x;
      if (x >= n && y >= m) return partsOf(trace, d, n, m, max).map((part) => ({ oldFrom: part.oldFrom + head, oldTo: part.oldTo + head, newFrom: part.newFrom + head, newTo: part.newTo + head }));
    }
  }
  return whole;
}

/** The path found by `differences`, walked back from the end: its edits, joined into parts. */
function partsOf(trace, edits, n, m, max) {
  const parts = [];
  let x = n;
  let y = m;
  for (let d = edits; d > 0; d--) {
    const reach = trace[d];
    const k = x - y;
    const down = k === -d || (k !== d && reach[k - 1 + max] < reach[k + 1 + max]);
    const fromK = down ? k + 1 : k - 1;
    const fromX = reach[fromK + max];
    const fromY = fromX - fromK;
    // The edit: one line of `b` added (down) or one line of `a` removed, then lines that are the same up to (x, y).
    const edit = down ? { oldFrom: fromX, oldTo: fromX, newFrom: fromY, newTo: fromY + 1 } : { oldFrom: fromX, oldTo: fromX + 1, newFrom: fromY, newTo: fromY };
    const next = parts[0];
    if (next && next.oldFrom === edit.oldTo && next.newFrom === edit.newTo) {
      next.oldFrom = edit.oldFrom;
      next.newFrom = edit.newFrom;
    } else {
      parts.unshift(edit);
    }
    x = fromX;
    y = fromY;
  }
  return parts;
}

/** Line numbers of one text in the other: `from`/`to` name the side asked about in each part, `otherFrom`/`otherTo` the other. */
function mapper(parts, lastLine) {
  return (line) => {
    let shift = 0;
    for (const part of parts) {
      if (line < part.from) break;
      // Inside a part: the line at the same place in what replaced it, or its last line; after a part that was removed whole.
      if (line < part.to) return Math.min(part.otherFrom + Math.min(line - part.from, Math.max(part.otherTo - part.otherFrom - 1, 0)), lastLine);
      shift = part.otherTo - part.to;
    }
    return line + shift;
  };
}

const lineEnd = (text, from) => { const end = text.indexOf('\n', from); return end === -1 ? text.length : end; };

/**
 * Where the lines of one version of a text are in another version (0-based).
 * Exact for every line that is the same in both, also between two separate edits;
 * a line that was changed maps to a line of what replaced it.
 * Used to look up a place in something built from the saved file (a PDF) while
 * the editor holds unsaved edits.
 * @returns {{toNew: (line: number) => number, toOld: (line: number) => number}}
 */
export function lineMap(oldText, newText) {
  const range = changedRange(oldText, newText);
  if (!range) return { toNew: (line) => line, toOld: (line) => line };
  // Only the lines from the first to the last difference are compared: the cost follows the edit, not the document.
  const start = oldText.lastIndexOf('\n', range.from - 1) + 1;
  const first = countLines(oldText, 0, start);
  const oldLines = oldText.slice(start, lineEnd(oldText, range.to)).split('\n');
  const newLines = newText.slice(start, lineEnd(newText, range.from + range.insert.length)).split('\n');
  const parts = differences(oldLines, newLines);
  const lastOld = first + oldLines.length - 1 + countLines(oldText, lineEnd(oldText, range.to), oldText.length);
  const lastNew = lastOld + newLines.length - oldLines.length;
  return {
    toNew: mapper(parts.map((p) => ({ from: p.oldFrom + first, to: p.oldTo + first, otherFrom: p.newFrom + first, otherTo: p.newTo + first })), lastNew),
    toOld: mapper(parts.map((p) => ({ from: p.newFrom + first, to: p.newTo + first, otherFrom: p.oldFrom + first, otherTo: p.oldTo + first })), lastOld),
  };
}
