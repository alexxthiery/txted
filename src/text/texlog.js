// What a LaTeX run reports: the errors in its log, and the changed files that
// made latexmk build. Pure text.
// Expects a log written with -file-line-error: "./file.tex:12: message".

const ERROR = /^((?:\.{0,2}\/|[\w-])[^:]*\.\w+):(\d+): (.*)$/;
const CONTEXT_WITHIN = 12; // lines after an error in which TeX shows what it had read
const MAX_ERRORS = 100;

/**
 * @param {string} log
 * @returns {{file: string, line: number, message: string, context: string}[]}
 *   `file` as TeX printed it (relative to where it ran), `line` 1-based,
 *   `context` the source text TeX had read on that line when it stopped.
 */
export function parseLog(log) {
  const lines = log.split(/\r?\n/);
  const errors = [];
  const seen = new Set();
  for (let index = 0; index < lines.length && errors.length < MAX_ERRORS; index++) {
    const match = ERROR.exec(lines[index]);
    if (!match || match[3].startsWith(' ==>')) continue; // "==> Fatal error occurred" sums up, it is not an error of its own
    const [, file, line, message] = match;
    const key = `${file}:${line}:${message}`;
    if (seen.has(key)) continue; // TeX repeats itself while recovering
    seen.add(key);
    let context = '';
    for (let ahead = index + 1; ahead < Math.min(lines.length, index + CONTEXT_WITHIN); ahead++) {
      if (ERROR.test(lines[ahead])) break;
      if (lines[ahead].startsWith(`l.${line} `)) { context = lines[ahead].slice(line.length + 3).trim(); break; }
    }
    errors.push({ file, line: Number(line), message, context });
  }
  return errors;
}

/**
 * The source files whose change made latexmk build again, as it names them
 * (relative to the folder it ran in). Empty when it had nothing to do.
 * Files that TeX writes itself (.aux, .toc) are left out: they explain the
 * second pass, not why a build started.
 * @param {string} output  what latexmk printed
 * @returns {string[]}
 */
export function changedSources(output) {
  const names = new Set();
  let listing = false;
  for (const line of output.split(/\r?\n/)) {
    if (line.startsWith('Category ')) listing = line.startsWith("Category 'changed_user'");
    else if (listing && line.startsWith('  ')) names.add(line.trim());
    else listing = false;
  }
  return [...names];
}
