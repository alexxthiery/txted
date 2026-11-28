// Smallest single replacement between two texts. Pure, no DOM.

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
