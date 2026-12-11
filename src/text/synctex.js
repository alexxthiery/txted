// Answers of the `synctex` command, which maps between a source line and a
// place in the PDF. Pure text.

/** The results in the output, in order: the "Key:value" lines of each, a result starting at its "Output:" line. */
function records(output) {
  const found = [];
  for (const line of output.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon);
    if (key === 'Output') found.push({});
    if (found.length) found.at(-1)[key] = line.slice(colon + 1);
  }
  return found;
}

/** The box of one result of `synctex view`, or null when it is not one. v is the baseline: the box starts H above it. */
function boxOf({ Page, h, v, W, H }) {
  const [page, left, baseline, width, height] = [Page, h, v, W, H].map(Number);
  if (![page, left, baseline, width, height].every(Number.isFinite) || Page === undefined) return null;
  return { page, x: left, y: baseline - height, width, height };
}

/** Whether two boxes of a page share a typeset line: one covers more than half the height of the other. */
function onOneLine(a, b) {
  const shared = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return shared > Math.min(a.height, b.height) / 2;
}

/**
 * Result of `synctex view` (source line -> PDF): the typeset lines that source line is on, in the order given.
 * The first is the place of the line; none when the line is not in the PDF.
 * synctex gives one box per piece of the line it found, and a box may be a part of a typeset line only
 * (a fraction of a formula, before the line that holds it): the boxes of one typeset line are joined.
 * @returns {{page: number, x: number, y: number, width: number, height: number}[]}
 *   page 1-based; lengths in PDF points, measured from the top left of the page.
 */
export const parseViewLines = (output) => typesetLines(records(output).map(boxOf).filter(Boolean));

/** Boxes joined per typeset line, in the order in which each line first comes. The boxes given are left as they are. */
export function typesetLines(boxes) {
  const lines = [];
  for (const box of boxes) {
    const line = lines.find((known) => known.page === box.page && onOneLine(known, box));
    if (!line) {
      lines.push({ ...box });
      continue;
    }
    const right = Math.max(line.x + line.width, box.x + box.width);
    const bottom = Math.max(line.y + line.height, box.y + box.height);
    line.x = Math.min(line.x, box.x);
    line.y = Math.min(line.y, box.y);
    line.width = right - line.x;
    line.height = bottom - line.y;
  }
  return lines;
}

/**
 * Result of `synctex edit` (place in the PDF -> source).
 * @returns {{file: string, line: number} | null}  line 1-based
 */
export function parseEdit(output) {
  const { Input, Line } = records(output)[0] ?? {};
  if (!Input || !Number.isFinite(Number(Line)) || Line === undefined) return null;
  return { file: Input, line: Number(Line) };
}
