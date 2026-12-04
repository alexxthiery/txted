// The header of settings that a Markdown file may start with (YAML front
// matter, as Pandoc, Quarto and Jekyll read it):
//   ---
//   title: "A study"
//   author: [A. Writer, B. Writer]
//   ---
// Pure text. Only what a reader is shown is read: title, subtitle, author
// and date, in the forms people write them in. This is not a YAML parser: a
// value written in a form not known here is taken as the words on its line.

const SHOWN = ['title', 'subtitle', 'author', 'date'];
const KEY = /^([A-Za-z][\w-]*):(?:[ \t]+(.*))?$/;

/** A scalar as written, without its quotes. */
function unquoted(value) {
  const text = value.trim();
  if (text.length >= 2 && text[0] === '"' && text.at(-1) === '"') return text.slice(1, -1).replace(/\\(["\\])/g, '$1');
  if (text.length >= 2 && text[0] === "'" && text.at(-1) === "'") return text.slice(1, -1).replaceAll("''", "'");
  return text;
}

/** The items of "[a, "b, c"]": split at the commas that are outside quotes. */
function flowItems(inner) {
  const items = [''];
  let quote = null;
  for (const char of inner) {
    if (char === ',' && !quote) {
      items.push('');
      continue;
    }
    if (quote === char) quote = null;
    else if (!quote && (char === '"' || char === "'")) quote = char;
    items[items.length - 1] += char;
  }
  return items.map(unquoted).filter((item) => item !== '');
}

/**
 * The lines a value is shown as, given what follows its key and the lines below that belong to it.
 * @param {string} rest     what stands after "key:" on its line
 * @param {string[]} below  the lines up to the next key
 */
function valueLines(rest, below) {
  const indented = below.map((line) => line.trim());
  if (/^[|>][+-]?$/.test(rest)) {
    // Pandoc reads the value as Markdown: lines that start with "|" are kept as lines, anything else is a paragraph.
    const kept = indented.every((line) => line === '' || line[0] === '|');
    const lines = kept && rest[0] === '|' ? indented.map((line) => line.replace(/^\|[ \t]?/, '')) : [indented.filter((line) => line !== '').join(' ')];
    while (lines.length && lines.at(-1) === '') lines.pop();
    return lines;
  }
  if (rest === '') {
    const items = below.map((line) => /^\s*-[ \t]+(.*)$/.exec(line)?.[1]).filter((item) => item !== undefined);
    // An author given as "- name: A" with other keys below it.
    if (items.length) return items.map((item) => unquoted(/^name:[ \t]+(.*)$/.exec(item)?.[1] ?? item));
    return [indented.filter((line) => line !== '').join(' ')].filter((line) => line !== '');
  }
  if (rest[0] === '[' && rest.at(-1) === ']') return flowItems(rest.slice(1, -1));
  return [unquoted(rest)];
}

/**
 * @param {string[]} lines  the lines of a Markdown text
 * @returns {{end: number, fields: Partial<Record<'title'|'subtitle'|'author'|'date', {line: number, lines: string[]}>>}|null}
 *   `end`: the number of lines the header takes, its closing line included. `fields`: what is shown of it;
 *   `line` is the line of the key (0-based), `lines` its value (the authors, or the lines of a text). null when the text has no header:
 *   it starts at the very first line, with a setting ("key: value") right below the "---".
 */
export function frontMatter(lines) {
  if (lines[0]?.trim() !== '---') return null;
  const close = lines.findIndex((line, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(line));
  if (close === -1) return null;
  // A document may also start with a rule and hold another one further down: what is between is its text.
  if (close > 1 && !KEY.test(lines[1]) && lines[1][0] !== '#') return null;
  const fields = {};
  for (let i = 1; i < close; i++) {
    const key = KEY.exec(lines[i]);
    if (!key) continue;
    let next = i + 1;
    while (next < close && !KEY.test(lines[next])) next++;
    if (SHOWN.includes(key[1]) && !fields[key[1]]) {
      const shown = valueLines((key[2] ?? '').trim(), lines.slice(i + 1, next));
      if (shown.length) fields[key[1]] = { line: i, lines: shown };
    }
    i = next - 1;
  }
  return { end: close + 1, fields };
}
