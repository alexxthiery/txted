// Answers of the `synctex` command, which maps between a source line and a
// place in the PDF. Pure text.

/** The fields of the first result in the output: "Key:value" lines up to the second "Output:". */
function firstRecord(output) {
  const fields = {};
  let records = 0;
  for (const line of output.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon === -1) continue;
    const key = line.slice(0, colon);
    if (key === 'Output' && ++records > 1) break;
    if (records === 1) fields[key] = line.slice(colon + 1);
  }
  return fields;
}

/**
 * Result of `synctex view` (source line -> PDF): the box of that line.
 * @returns {{page: number, x: number, y: number, width: number, height: number} | null}
 *   page 1-based; lengths in PDF points, measured from the top left of the page.
 */
export function parseView(output) {
  const { Page, h, v, W, H } = firstRecord(output);
  const [page, left, baseline, width, height] = [Page, h, v, W, H].map(Number);
  if (![page, left, baseline, width, height].every(Number.isFinite) || Page === undefined) return null;
  return { page, x: left, y: baseline - height, width, height };
}

/**
 * Result of `synctex edit` (place in the PDF -> source).
 * @returns {{file: string, line: number} | null}  line 1-based
 */
export function parseEdit(output) {
  const { Input, Line } = firstRecord(output);
  if (!Input || !Number.isFinite(Number(Line)) || Line === undefined) return null;
  return { file: Input, line: Number(Line) };
}
