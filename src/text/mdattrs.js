// Pandoc's attribute lists, as written after a heading, a fenced div or a
// bracketed span:  {#identifier .class key="value"}
// Pure text. Braces that hold anything else are text of the document.

// One item, from where the last one ended: #id, .class, key=value (bare or quoted), or the "-" that stands for .unnumbered.
const ITEM = /\s*(?:#([\p{L}\p{N}_:.-]+)|\.([\p{L}\p{N}_:-]+)|([A-Za-z][\w:-]*)=(?:"([^"]*)"|'([^']*)'|([^\s{}"']+))|(-))(?=\s|$)/uy;

/**
 * @param {string} inner  what stands between the braces
 * @returns {{id: string|null, classes: string[], values: Record<string, string>}|null}  null when it is not an attribute list
 */
export function parseAttributes(inner) {
  const attributes = { id: null, classes: [], values: {} };
  ITEM.lastIndex = 0;
  let end = 0;
  for (let item = ITEM.exec(inner); item; item = ITEM.exec(inner)) {
    const [, id, name, key, double, single, bare, dash] = item;
    if (id) attributes.id ??= id;
    else if (name) attributes.classes.push(name);
    else if (dash) attributes.classes.push('unnumbered');
    else attributes.values[key] = double ?? single ?? bare;
    end = ITEM.lastIndex;
  }
  return end > 0 && inner.slice(end).trim() === '' ? attributes : null;
}

/**
 * A title and the attribute list written after it: "Results {#sec:results}".
 * @returns {{text: string, attributes: ReturnType<typeof parseAttributes>}}  `attributes` is null, and `text` as given, when there is no list
 */
export function trailingAttributes(title) {
  const found = /^(.*?)[ \t]*\{([^{}]*)\}[ \t]*$/s.exec(title);
  const attributes = found && parseAttributes(found[2]);
  return attributes ? { text: found[1], attributes } : { text: title, attributes: null };
}
