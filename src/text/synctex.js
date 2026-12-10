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
 * Result of `synctex view` (source line -> PDF): the box of that line.
 * synctex gives one box per piece of the line it found, and the first may be a part of the typeset line only
 * (a fraction of a formula, before the line that holds it): the answer is the first box, widened by the
 * others on its typeset line. Where the source line runs on to a second typeset line, the first one is the place.
 * @returns {{page: number, x: number, y: number, width: number, height: number} | null}
 *   page 1-based; lengths in PDF points, measured from the top left of the page.
 */
export function parseView(output) {
  const [first, ...others] = records(output).map(boxOf);
  if (!first) return null;
  const line = [first, ...others.filter((box) => box && box.page === first.page && onOneLine(first, box))];
  const x = Math.min(...line.map((box) => box.x));
  const y = Math.min(...line.map((box) => box.y));
  return {
    page: first.page,
    x,
    y,
    width: Math.max(...line.map((box) => box.x + box.width)) - x,
    height: Math.max(...line.map((box) => box.y + box.height)) - y,
  };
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
