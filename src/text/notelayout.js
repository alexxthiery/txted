// Which notes to show beside a PDF, and where: the rules behind pdfnotes.js.
// Pure, no DOM.

/**
 * The comments to show as notes: those of the whole paper, with the open file
 * taken from the editor, so that a comment appears as soon as it is typed.
 * @param {{index: number, line: number, lastLine: number, text: string, body: string}[]} own
 *   comments of the open file; `line`, where the commented text starts, and `lastLine`, where the comment ends,
 *   are 0-based, in the text being edited
 * @param {{files: {path: string, name: string, comments: {line: number, lastLine: number, text: string, comment: string}[]}[]} | null} paper
 *   the paper as the server lists it; null when not known (yet)
 * @param {string} path  the open file
 * @param {(line: number) => number} toSavedLine  line of the edited text -> line of the saved text (0-based)
 * @returns {{file: string, line: number, to: number, text: string, comment: string, index: number|null, name: string|null}[]}
 *   `line` to `to` are the lines of the comment, 1-based, in the text the PDF was built from; `index` is the
 *   comment's place in `own`, null for another file; `name` names another file
 */
export function noteItems(own, paper, path, toSavedLine) {
  const mine = own.map((comment) => {
    const line = toSavedLine(comment.line) + 1;
    return { file: path, line, to: Math.max(line, toSavedLine(comment.lastLine) + 1), text: comment.text, comment: comment.body, index: comment.index, name: null };
  });
  const files = paper?.files ?? [];
  const listed = files.flatMap((entry) => (entry.path === path
    ? mine // the server only knows the saved text of the open file
    : entry.comments.map((comment) => ({ file: entry.path, line: comment.line, to: comment.lastLine, text: comment.text, comment: comment.comment, index: null, name: entry.name }))));
  return files.some((entry) => entry.path === path) ? listed : [...mine, ...listed];
}

/** Names the lines of a comment: what its place in the PDF is kept under. */
export const lineKey = ({ file, line, to }) => `${file}:${line}:${to}`;

/**
 * The places known in one PDF, kept for the next one, which was built from a text whose lines have other
 * numbers in `file`: each stretch of that file under the numbers its lines have now. Without this, a save
 * that adds a line above the comments would leave every note below it without a place until looked up again.
 * @param {Map<string, object|null>} places  lineKey -> place
 * @param {string} file  the file whose lines moved
 * @param {(line: number) => number} toNew  0-based line of the text the last PDF was built from -> line of the text this one was
 * @returns {Map<string, object|null>}
 */
export function carriedPlaces(places, file, toNew) {
  const carried = new Map();
  for (const [key, place] of places) {
    const [, of, line, to] = /^(.*):(\d+):(\d+)$/.exec(key);
    carried.set(of === file ? lineKey({ file, line: toNew(Number(line) - 1) + 1, to: toNew(Number(to) - 1) + 1 }) : key, place);
  }
  return carried;
}

/**
 * The notes that can be drawn, each with its `place` in the PDF.
 * A line not looked up in the PDF on screen yet keeps the place it had in the
 * PDF before: after a build the notes stay put while every line is located again.
 * @param {object[]} items  from noteItems
 * @param {Map<string, object|null>} now     lineKey -> place in the PDF on screen; null when the line is not in it
 * @param {Map<string, object|null>} before  the same for the PDF that was on screen before
 * @returns {object[]} the items that have a place, each with `place` added
 */
export function placedNotes(items, now, before) {
  return items.flatMap((item) => {
    const key = lineKey(item);
    const place = now.has(key) ? now.get(key) : before.get(key);
    return place ? [{ ...item, place }] : [];
  });
}

/**
 * Tops for notes that must not overlap: each as close to where it belongs as
 * the notes above it allow.
 * @param {{top: number, height: number}[]} notes  where each wants to be, in any order
 * @param {number} gap  space kept between two notes
 * @returns {number[]} the top of each note, in the order given
 */
export function stackNotes(notes, gap) {
  const tops = new Array(notes.length);
  let free = -Infinity; // first position not taken
  for (const index of notes.map((_, i) => i).sort((a, b) => notes[a].top - notes[b].top || a - b)) {
    tops[index] = Math.max(notes[index].top, free);
    free = tops[index] + notes[index].height + gap;
  }
  return tops;
}

const boxOf = (place) => [place.page, place.x, place.y, place.width, place.height];
const signature = (note) => [note.file, note.line, note.text, note.comment, note.index, ...boxOf(note.place), ...(note.place.lines ?? []).flatMap(boxOf)].join('\u0000');

/** Whether two lists of placed notes would be drawn the same. `before` is null when nothing was drawn yet. */
export function sameNotes(before, after) {
  return before !== null && before.length === after.length && before.every((note, index) => signature(note) === signature(after[index]));
}
