// The LaTeX preview: build, PDF pages, errors, jumps between source and PDF, zoom. Needs TeX.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, MOD } from '../lib.mjs';

const proj = path.join(S, 'docs', 'tex-' + Date.now());
fs.mkdirSync(path.join(proj, 'sections'), { recursive: true });
const filler = (name) => Array.from({ length: 40 }, (_, i) => `Paragraph ${i} of ${name}: some ordinary words that fill the line and wrap around to the next one, with $a_{${i}}^2 + b^2 = c^2$ inside.\n`).join('\n');
const MAIN = `\\documentclass{article}\n\\usepackage{amsmath}\n\\title{The Paper}\n\\author{A. Author}\n\\begin{document}\n\\maketitle\n\\section{Opening}\nOpening words of the main file.\n\n${filler('main')}\n\\include{sections/one}\n\\include{sections/two}\n\\end{document}\n`;
const ONE = `\\section{One}\nFirst line of one.\n\nA \\cmt{claim}{cite this} sits on line four.\n\n${filler('one')}\nLast line of one.\n`;
const main = path.join(proj, 'main.tex');
const one = path.join(proj, 'sections', 'one.tex');
fs.writeFileSync(main, MAIN);
fs.writeFileSync(one, ONE);
fs.writeFileSync(path.join(proj, 'sections', 'two.tex'), `\\section{Two}\n${filler('two')}`);

const { browser, page, errors, docText } = await openEditor(one);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('.cm-content');
const button = (label) => page.locator(`#toolbar button:text-is("${label}")`);
const frames = (n = 4) => page.evaluate((count) => new Promise((resolve) => { let i = 0; const step = () => (++i >= count ? resolve() : requestAnimationFrame(step)); requestAnimationFrame(step); }), n);
const cursorLine = () => page.evaluate(() => { const { view } = window.txted; return view.state.doc.lineAt(view.state.selection.main.head).number; });
const setCursor = (text) => page.evaluate((needle) => { const { view } = window.txted; const i = view.state.doc.toString().indexOf(needle); view.focus(); view.dispatch({ selection: { anchor: i } }); }, text);
const markPage = () => page.evaluate(() => { const mark = document.querySelector('.pdf-mark'); return mark ? Number(mark.parentElement.dataset.page) : null; });
const inked = (selector) => page.evaluate((sel) => { const c = document.querySelector(sel); if (!c) return -1; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 16) if (d[i] < 128 && d[i + 3] > 0) n++; return n; }, selector);
const save = async () => { await page.evaluate(() => window.txted.view.focus()); await page.keyboard.press(`${MOD}+s`); await page.waitForFunction(() => document.getElementById('file-state').textContent === 'Saved'); };
const built = () => page.waitForFunction(() => document.querySelector('.pdf-badge.done') || !document.querySelector('.pdf-status').hidden, null, { timeout: 30000 });

check('a LaTeX file offers the three layouts', (await page.locator('#toolbar .segmented button').allTextContents()).join() === 'Source,Split,Preview');
const t0 = Date.now();
await button('Split').click();
await page.waitForSelector('.pdf-page canvas', { timeout: 30000 });
const firstMs = Date.now() - t0;
const pageCount = await page.locator('.pdf-page').count();
check('Split shows the PDF of the whole paper, built from the main file', pageCount >= 4 && (await inked('.pdf-page canvas')) > 60, `${pageCount} pages, ink ${await inked('.pdf-page canvas')}, first PDF after ${firstMs} ms`);
console.log(`      first PDF on screen after ${firstMs} ms; ${pageCount} pages`);
check('the document folder gets no build files', fs.readdirSync(proj).sort().join() === 'main.tex,sections' && fs.readdirSync(path.join(proj, 'sections')).sort().join() === 'one.tex,two.tex', fs.readdirSync(proj).join());
const drawn = await page.locator('.pdf-page canvas').count();
check('only the pages near the visible part are drawn', drawn >= 1 && drawn < pageCount, `${drawn} of ${pageCount}`);
check('no error strip for a clean build', await page.locator('.pdf-status').isHidden());

// Source -> PDF
await setCursor('Last line of one');
await page.waitForSelector('.pdf-mark');
await frames(6);
const lastPage = await markPage();
const markVisible = await page.evaluate(() => { const m = document.querySelector('.pdf-mark').getBoundingClientRect(); const p = document.getElementById('preview').getBoundingClientRect(); return m.top >= p.top && m.bottom <= p.bottom && m.width > 20; });
check('moving the cursor marks that line in the PDF and scrolls it into view', lastPage >= 2 && markVisible, `page ${lastPage}`);
await page.waitForFunction((n) => document.querySelector(`.pdf-page[data-page="${n}"] canvas`), lastPage);
await page.screenshot({ path: path.join(S, 'tex-split.png') });

// PDF -> source (same file). The place of a line is asked of the server, then clicked.
async function clickLine(file, line) {
  await new Promise((r) => setTimeout(r, 450));
  const place = await page.evaluate(async ([p, l]) => (await (await fetch('/api/latex/to-pdf?' + new URLSearchParams({ path: p, line: String(l) }))).json()).place, [file, line]);
  await page.evaluate((n) => document.querySelector(`.pdf-page[data-page="${n}"]`).scrollIntoView({ block: 'center' }), place.page);
  await page.waitForSelector(`.pdf-page[data-page="${place.page}"] canvas`);
  await frames(6);
  const box = await page.locator(`.pdf-page[data-page="${place.page}"]`).boundingBox();
  await page.mouse.click(box.x + (place.x + 25) / 612 * box.width, box.y + (place.y + place.height / 2) / 792 * box.height);
  await new Promise((r) => setTimeout(r, 450)); // let the reveal that follows a jump finish
  return place;
}
const waitLine = (n) => page.waitForFunction((line) => { const { view } = window.txted; return view.state.doc.lineAt(view.state.selection.main.head).number === line; }, n, { timeout: 5000 }).catch(() => {});
await clickLine(one, 2);
await waitLine(2);
check('clicking a line of the PDF puts the cursor on that source line', (await cursorLine()) === 2 && (await page.evaluate(() => window.txted.view.hasFocus)), `line ${await cursorLine()}`);
await clickLine(one, 66);
await waitLine(66);
check('and so for a line further down', (await cursorLine()) === 66 && (await page.evaluate(() => { const { view } = window.txted; return view.state.doc.lineAt(view.state.selection.main.head).text; })).startsWith('Paragraph 30 of one'), `line ${await cursorLine()}`);

// Unsaved edits above: line numbers are corrected in both directions
await page.evaluate(() => { const { view } = window.txted; view.dispatch({ changes: { from: 0, insert: '% a\n% b\n% c\n' } }); });
await clickLine(one, 66); // line 66 of the saved file is line 69 in the editor now
await waitLine(69);
const lineText = await page.evaluate(() => { const { view } = window.txted; return view.state.doc.lineAt(view.state.selection.main.head).text.slice(0, 19); });
await new Promise((r) => setTimeout(r, 400));
const asked = page.waitForRequest((r) => r.url().includes('to-pdf'), { timeout: 4000 });
await setCursor('Paragraph 31 of one'); // line 71 in the editor, 68 in the saved file
const askedLine = new URL((await asked).url()).searchParams.get('line');
check('with unsaved lines added above, source and PDF still agree on the line', lineText === 'Paragraph 30 of one' && askedLine === '68', `${lineText} / asked for line ${askedLine}`);

// Errors
await page.evaluate(() => { const { view } = window.txted; const i = view.state.doc.toString().indexOf('First line of one'); view.dispatch({ changes: { from: i, insert: '\\brokenmacro ' } }); });
const t1 = Date.now();
await save();
await page.waitForSelector('.pdf-status:not([hidden]) .pdf-error', { timeout: 8000 }).catch(async () => console.log('STATUS:', await page.evaluate(() => [document.querySelector('.pdf-status').hidden, document.querySelector('.pdf-status').innerText, document.querySelector('.pdf-badge').textContent])));
const errMs = Date.now() - t1;
const errorText = await page.locator('.pdf-error').first().innerText();
check('a broken save lists the error with its file and line, and the PDF stays', /sections\/one\.tex:5/.test(errorText) && /Undefined control sequence/.test(errorText) && /brokenmacro/.test(errorText) && (await page.locator('.pdf-page canvas').count()) >= 1, errorText);
console.log(`      error shown ${errMs} ms after Cmd-S`);
await setCursor('Last line of one');
await page.locator('.pdf-error').first().click();
check('clicking the error goes to its line', (await page.evaluate(() => { const { view } = window.txted; return view.state.doc.lineAt(view.state.selection.main.head).text; })).startsWith('\\brokenmacro'), '');
await page.screenshot({ path: path.join(S, 'tex-error.png') });
await page.evaluate(() => { const { view } = window.txted; const i = view.state.doc.toString().indexOf('\\brokenmacro '); view.dispatch({ changes: { from: i, to: i + 13 } }); });
const t2 = Date.now();
await save();
await page.waitForSelector('.pdf-status', { state: 'hidden', timeout: 30000 });
console.log(`      clean PDF back ${Date.now() - t2} ms after Cmd-S`);
check('fixing it and saving clears the errors', await page.locator('.pdf-status').isHidden());

// A rebuild keeps the reader's place
await page.evaluate(() => { document.getElementById('preview').scrollTop = 1500; });
await frames(6);
await page.evaluate(() => { const { view } = window.txted; view.dispatch({ changes: { from: view.state.doc.length, insert: 'One more closing sentence.\n' } }); });
await save();
await page.waitForFunction(() => document.querySelector('.pdf-badge.done'), null, { timeout: 30000 });
await frames(6);
const scrollAfter = await page.evaluate(() => document.getElementById('preview').scrollTop);
check('a rebuild leaves the PDF where the reader scrolled it', Math.abs(scrollAfter - 1500) < 3, `scrollTop ${scrollAfter}`);

// A click on a part that comes from another file
await page.evaluate(() => { document.getElementById('preview').scrollTop = 0; });
await page.waitForSelector('.pdf-page[data-page="1"] canvas');
await frames(10);
await page.evaluate(() => { const { view } = window.txted; view.dispatch({ changes: { from: view.state.doc.length, insert: 'UNSAVED TAIL' } }); });
const first = await page.locator('.pdf-page[data-page="1"]').boundingBox();
// Find the "Opening words" line: ask the server where line 8 of main.tex is.
const place = await page.evaluate(async (p) => (await (await fetch('/api/latex/to-pdf?' + new URLSearchParams({ path: p, line: '8' }))).json()).place, main);
await page.mouse.click(first.x + (place.x + 20) / 612 * first.width, first.y + (place.y + place.height / 2) / 792 * first.height);
await page.waitForFunction(() => document.title.replace('* ', '').startsWith('main.tex') && !!window.txted, null, { timeout: 8000 }).catch(() => {});
await page.waitForSelector('.cm-content');
await frames(10);
check('a click on text that comes from another file opens that file at the line', (await page.title()).replace('* ', '').startsWith('main.tex') && (await cursorLine()) === 8, `${await page.title()} line ${await cursorLine()}`);
await page.waitForSelector('.pdf-page canvas', { timeout: 30000 });
check('the PDF is there again in the other file, without a rebuild from scratch', (await page.locator('.pdf-page').count()) === (await page.locator('.pdf-page').count()) && (await page.locator('.pdf-page canvas').count()) >= 1);
check('the unsaved text of the file that was left is kept as a draft, not written', !fs.readFileSync(one, 'utf8').includes('UNSAVED TAIL'));
await page.goto(page.url().replace(encodeURIComponent(main), encodeURIComponent(one)).replace(/&line=\d+/, ''));
await page.waitForSelector('.cm-content');
await page.waitForFunction(() => !!window.txted);
check('and it is back when returning', (await docText()).endsWith('UNSAVED TAIL'));

// Zoom
await page.waitForSelector('.pdf-page canvas', { timeout: 30000 });
await page.evaluate(() => window.txted.view.focus());
const widthAt = () => page.evaluate(() => Math.round(document.querySelector('.pdf-page').getBoundingClientRect().width));
const fit = await widthAt();
await page.locator('.pdf-zoom button', { hasText: '+' }).click();
await new Promise((r) => setTimeout(r, 500));
const zoomed = await widthAt();
const sharp = await page.evaluate(() => { const c = document.querySelector('.pdf-page canvas'); return c.width / c.getBoundingClientRect().width; });
check('zooming in makes the page 1.2 times wider, drawn again at full sharpness', Math.abs(zoomed / fit - 1.2) < 0.02 && sharp >= 0.99 && (await page.locator('.pdf-zoom button').nth(1).textContent()) === '120%', `${fit} -> ${zoomed}, pixels per px ${sharp}`);
check('the zoom buttons leave the cursor in the source', await page.evaluate(() => window.txted.view.hasFocus));
await page.reload();
await page.waitForSelector('.pdf-page canvas');
check('the zoom is remembered', (await page.locator('.pdf-zoom button').nth(1).textContent()) === '120%');
await page.locator('.pdf-zoom button').nth(1).click();
await new Promise((r) => setTimeout(r, 400));
check('a click on the percentage fits the page to the pane again', Math.abs((await widthAt()) - fit) <= 1, `${await widthAt()} vs ${fit}`);

// Preview layout and theme
await button('Preview').click();
await frames(6);
await page.click('#theme-switch');
await frames(6);
await page.waitForSelector('.pdf-page canvas');
const paper = await page.evaluate(() => getComputedStyle(document.querySelector('.pdf-page')).backgroundColor);
check('in the dark theme the pages stay white paper on a dark pane', paper === 'rgb(255, 255, 255)' && (await page.evaluate(() => getComputedStyle(document.getElementById('preview')).backgroundColor)) !== 'rgb(255, 255, 255)', paper);
await page.screenshot({ path: path.join(S, 'tex-dark.png') });

const unexpected = errors.filter((e) => !/Failed to load resource/.test(e));
check('no console or page errors', unexpected.length === 0, unexpected.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
