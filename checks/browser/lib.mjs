// What every check uses: a browser of the chosen engine, a txted server of this
// working copy with a state folder of its own, and PASS / FAIL lines.
// Each check is a script that runs alone: node suite/<name>.mjs

import { chromium, webkit } from 'playwright';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ENGINES = { chromium, webkit };
/** The browser engine: TXTED_ENGINE=webkit (Safari's, the default) or chromium (Chrome's). */
export const ENGINE = process.env.TXTED_ENGINE ?? 'webkit';
if (!ENGINES[ENGINE]) throw new Error(`TXTED_ENGINE must be webkit or chromium, not "${ENGINE}"`);

/** A folder for this run alone: the documents a check writes go to S/docs, pictures of the page to S. */
export const S = fs.mkdtempSync(path.join(os.tmpdir(), 'txted-check-'));
fs.mkdirSync(path.join(S, 'docs'));

/** The command line of this working copy, never the one installed on the machine. */
export const TXTED = path.resolve(import.meta.dirname, '../../bin/txted.js');
// A state folder of its own: the settings, drafts and server of the person at the keyboard are not touched.
// TXTED_NO_DIALOG: no system save dialog may open on their screen.
export const env = { ...process.env, TXTED_HOME: path.join(S, 'home'), TXTED_NO_OPEN: '1', TXTED_NO_DIALOG: '1' };
export const txted = (...args) => execFileSync('node', [TXTED, ...args], { env, encoding: 'utf8' }).trim();

// However the script ends, its server stops, and its folder goes unless TXTED_KEEP=1 asks to look at it.
// A script that is interrupted or stopped by the runner ends the same way.
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(1));
process.on('exit', () => {
  try {
    execFileSync('node', [TXTED, '--stop'], { env, stdio: 'ignore' });
  } catch {
    // nothing to stop: the script ended before it started a server
  }
  if (process.env.TXTED_KEEP) console.log(`kept: ${S}`);
  else fs.rmSync(S, { recursive: true, force: true });
});

/**
 * The key CodeMirror calls "Mod": Cmd on a Mac, Ctrl elsewhere. Use it as `${MOD}+k` in a key press.
 * With Shift, write the letter in upper case (`${MOD}+Shift+S`), as a keyboard sends it: with a lower-case
 * letter the editor sees Ctrl+s on Linux and saves instead of asking where to save.
 */
export const MOD = process.platform === 'darwin' ? 'Meta' : 'Control';

let failures = 0;
/** Print one line for a behaviour: PASS, or FAIL with `detail` (what was seen instead). */
export function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + detail}`);
}
export const failed = () => failures;

/**
 * Open `file` in txted, in a new browser.
 * @param {string} file
 * @param {object} [pageOptions]  options of the browser page, added to the usual 1280 x 800 window (Playwright's newPage)
 * @returns {Promise<{browser, page, errors: string[], docText: () => Promise<string>, text: (selector: string) => Promise<string>, url: string}>}
 *   `errors` collects what the page logs as errors; `docText` is the text in the editor.
 */
export async function openEditor(file, pageOptions = {}) {
  const url = txted(file);
  const browser = await ENGINES[ENGINE].launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, ...pageOptions });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForSelector('.cm-content');
  const docText = () => page.evaluate(() => window.txted.view.state.doc.toString());
  const text = (sel) => page.textContent(sel);
  return { browser, page, errors, docText, text, url };
}
