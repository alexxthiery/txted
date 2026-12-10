// A paper that loads fonts by name is typeset with LuaLaTeX without having to say so. Needs TeX.
// pdfLaTeX prints "Unicode character ... not set up for use with LaTeX" on it; XeLaTeX does not find
// a font that only the TeX installation has ("installed font not found").
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed } from '../lib.mjs';

const folder = path.join(S, 'docs', 'engine');
fs.mkdirSync(folder);
const paper = path.join(folder, 'paper.tex');
// As Pandoc writes a preamble: a branch for pdfLaTeX, and fonts by name for the engine the paper was built with.
// TeX Gyre Pagella comes with TeX; it is not a font of the system.
fs.writeFileSync(paper, [
  '\\documentclass{article}',
  '\\usepackage{iftex}',
  '\\ifPDFTeX',
  '  \\usepackage[utf8]{inputenc}',
  '\\else',
  '  \\usepackage{unicode-math}',
  '  \\setmainfont{TeX Gyre Pagella}',
  '\\fi',
  '\\begin{document}',
  'A diagram in text:',
  '\\begin{verbatim}',
  'parent \u2500\u2500\u2500 child',
  '\\end{verbatim}',
  'Text after the diagram.',
  '\\end{document}',
  '',
].join('\n'));

const { browser, page, errors } = await openEditor(paper);
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('txted.layout', 'split'); });
await page.reload();
const built = await page.waitForSelector('.pdf-page canvas', { timeout: 120000 }).then(() => true, () => false);
const strip = await page.locator('.pdf-status').isHidden() ? '' : (await page.locator('.pdf-status').innerText()).slice(0, 300);
check('a paper with a Pandoc preamble, a font by name and box-drawing characters builds, and no error is listed', built && strip === '', strip);
const log = fs.readFileSync(path.join(S, 'home', 'build', fs.readdirSync(path.join(S, 'home', 'build'))[0], 'paper.log'), 'utf8');
check('it was typeset with LuaLaTeX', /^This is Lua/.test(log), log.split('\n')[0]);
await page.evaluate(() => { const { view } = window.txted; const i = view.state.doc.toString().indexOf('Text after'); view.focus(); view.dispatch({ selection: { anchor: i } }); });
check('the cursor in the source still marks its place in the PDF', await page.waitForSelector('.pdf-mark', { timeout: 15000 }).then(() => true, () => false));

check('no console or page errors', errors.length === 0, errors.join(' | '));
await browser.close();
process.exit(failed() ? 1 : 0);
