// The outline of a LaTeX paper made of several files.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted } from '../lib.mjs';

const proj = path.join(S, 'docs', 'outline-' + Date.now());
for (const d of ['chapters', 'sections']) fs.mkdirSync(path.join(proj, d), { recursive: true });
const main = path.join(proj, 'main.tex');
fs.writeFileSync(main, '\\documentclass{article}\n\\begin{document}\n\\section{Intro}\n\\input{chapters/a}\n\\input{chapters/b}\n\\section{End}\nLast words.\n\\end{document}\n');
fs.writeFileSync(path.join(proj, 'chapters', 'a.tex'), '\\section{A}\ntext\n\\input{sections/a1}\n\\subsection{A tail}\nmore\n');
fs.writeFileSync(path.join(proj, 'sections', 'a1.tex'), 'lead-in\n\\subsection{Deep}\nbody\n');
fs.writeFileSync(path.join(proj, 'chapters', 'b.tex'), '\\input{sections/b1}\nafter b1\n');
fs.writeFileSync(path.join(proj, 'sections', 'b1.tex'), '\\section{B}\nbody of b\n');
const loose = path.join(S, 'docs', 'looseo-' + Date.now(), 'fragment.tex');
fs.mkdirSync(path.dirname(loose));
fs.writeFileSync(loose, '\\section{Alone}\ntext\n');

const { browser, page, errors, docText } = await openEditor(main);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('.cm-content');
const button = (label) => page.locator(`#toolbar button:text-is("${label}")`);
const side = () => page.locator('#sidebar .side-heading').allTextContents();
const current = () => page.locator('#sidebar .side-heading.current').allTextContents();
const opened = (name) => page.waitForFunction((n) => document.title.replace('* ', '').startsWith(n) && !!window.txted, name);
const cursorLine = () => page.evaluate(() => { const { view } = window.txted; return view.state.doc.lineAt(view.state.selection.main.head).number; });
const goto = async (file) => { await page.goto(page.url().replace(/path=[^&]*/, 'path=' + encodeURIComponent(file)).replace(/&line=\d+/, '')); await page.waitForFunction(() => !!window.txted); };
const waitSide = (n) => page.waitForFunction((count) => document.querySelectorAll('#sidebar .side-heading').length === count, n, { timeout: 5000 }).catch(() => {});

await button('Outline').click();
await waitSide(6);
check('on the main file the outline shows the structure of the whole paper, in reading order', (await side()).join() === 'Intro,A,Deep,A tail,B,End', (await side()).join());
check('levels are indented across files', JSON.stringify(await page.locator('#sidebar .side-heading').evaluateAll((l) => l.map((i) => i.style.paddingLeft))) === JSON.stringify(['10px', '10px', '24px', '24px', '10px', '10px']));
await page.screenshot({ path: path.join(S, 'paper-outline.png') });
await page.evaluate(() => { const { view } = window.txted; const i = view.state.doc.toString().indexOf('Last words'); view.focus(); view.dispatch({ selection: { anchor: i } }); });
check('the section holding the cursor is highlighted', (await current()).join() === 'End');
await page.evaluate(() => { const { view } = window.txted; const i = view.state.doc.toString().indexOf('\\input{chapters/b}'); view.dispatch({ changes: { from: i, insert: '\\section{Typed now}\n' } }); });
await waitSide(7);
check('a heading typed in this file appears at its place among the others', (await side()).join() === 'Intro,A,Deep,A tail,Typed now,B,End', (await side()).join());

await page.locator('#sidebar .side-heading', { hasText: 'Deep' }).click();
await opened('a1.tex');
await waitSide(7);
check('a click on a heading of another file opens that file at the heading', (await cursorLine()) === 2 && (await docText()).startsWith('lead-in'), `line ${await cursorLine()}`);
check('the outline is still the whole paper there, with the heading typed and not saved in the file that was left', (await side()).join() === 'Intro,A,Deep,A tail,Typed now,B,End' && (await current()).join() === 'Deep' && !fs.readFileSync(main, 'utf8').includes('Typed now'), `${(await side()).join()} / ${(await current()).join()}`);
await page.evaluate(() => { const { view } = window.txted; view.focus(); view.dispatch({ selection: { anchor: 0 } }); });
check('above the first heading of a file, the section it was pulled into is the current one', (await current()).join() === 'A', (await current()).join());

await goto(path.join(proj, 'chapters', 'b.tex'));
await waitSide(7);
await page.evaluate(() => { const { view } = window.txted; view.focus(); view.dispatch({ selection: { anchor: view.state.doc.length } }); });
check('a file with no heading of its own still shows the paper, and where it is in it', (await side()).length === 7 && (await current()).join() === 'B', `${(await side()).join()} / ${(await current()).join()}`);

await goto(loose);
await waitSide(1);
await new Promise((r) => setTimeout(r, 400));
check('a LaTeX file with no main document shows its own headings, with no error', (await side()).join() === 'Alone' && (await page.locator('.banner-error').count()) === 0, (await side()).join());

const unexpected = errors.filter((e) => !/Failed to load resource|access control checks/.test(e));
check('no unexpected console or page errors', unexpected.length === 0, unexpected.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
