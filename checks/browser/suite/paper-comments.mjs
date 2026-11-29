// The Comments panel of a LaTeX paper made of several files.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, MOD } from '../lib.mjs';

const proj = path.join(S, 'docs', 'paper-' + Date.now());
fs.mkdirSync(path.join(proj, 'chapters'), { recursive: true });
fs.mkdirSync(path.join(proj, 'sections'), { recursive: true });
const main = path.join(proj, 'main.tex');
const a1 = path.join(proj, 'sections', 'a1.tex');
fs.writeFileSync(main, '\\documentclass{article}\n\\begin{document}\nAn \\cmt{opening}{too long?} sentence with more words.\n\\input{chapters/a}\n\\input{chapters/b}\n\\end{document}\n');
fs.writeFileSync(path.join(proj, 'chapters', 'a.tex'), '\\section{A}\n\\input{sections/a1}\nFirst \\cmt{claim}{cite} and second \\cmt{claim}{really?}.\n');
fs.writeFileSync(a1, 'one\ntwo\nthree\nDeep \\cmt{formula}{check the factor} here.\n');
fs.writeFileSync(path.join(proj, 'chapters', 'b.tex'), '\\section{B}\nNothing.\n');
const loose = path.join(S, 'docs', 'loose-' + Date.now(), 'fragment.tex');
fs.mkdirSync(path.dirname(loose));
fs.writeFileSync(loose, 'A \\cmt{b}{c} alone.\n');

const { browser, page, errors, docText } = await openEditor(main);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('.cm-content');
const button = (label) => page.locator(`#toolbar button:text-is("${label}")`);
const heads = () => page.locator('#panel .panel-file').evaluateAll((list) => list.map((e) => `${e.children[0].textContent}=${e.children[1].textContent}${e.classList.contains('current') ? '*' : ''}`));
const opened = (name) => page.waitForFunction((n) => document.title.replace('* ', '').startsWith(n) && !!window.txted, name);
const cursorLine = () => page.evaluate(() => { const { view } = window.txted; return view.state.doc.lineAt(view.state.selection.main.head).number; });

await button('Comments').click();
await page.waitForSelector('#panel .panel-file');
check('on the main file the panel lists the comments of the whole paper, by file, in reading order', (await page.textContent('#panel h2')) === 'Comments (4)' && (await heads()).join() === 'main.tex=1*,chapters/a.tex=2,sections/a1.tex=1', `${await page.textContent('#panel h2')} / ${(await heads()).join()}`);
check('each comment shows its text and its note', (await page.locator('#panel .panel-item').nth(3).innerText()).replace(/\s+/g, ' ').trim() === 'formula check the factor', JSON.stringify(await page.locator('#panel .panel-item').nth(3).innerText()));
await page.screenshot({ path: path.join(S, 'paper-comments.png') });

// A comment added here appears at once, in this file's group
await page.evaluate(() => { const { view } = window.txted; const i = view.state.doc.toString().indexOf('sentence'); view.focus(); view.dispatch({ selection: { anchor: i, head: i + 8 } }); });
await page.keyboard.press(`${MOD}+k`);
await page.keyboard.type('new remark');
await page.keyboard.press('Enter');
check('a comment added in this file is listed immediately', (await page.textContent('#panel h2')) === 'Comments (5)' && (await heads())[0] === 'main.tex=2*', (await heads()).join());
check('this file\'s comments keep their remove button, the others have none', (await page.locator('#panel .panel-remove').count()) === 2);

// Click a comment of another file
await page.locator('#panel .panel-item', { hasText: 'check the factor' }).click();
await opened('a1.tex');
await page.waitForSelector('#panel .panel-file');
check('a click on a comment of another file opens that file at the comment', (await cursorLine()) === 4 && (await page.evaluate(() => window.txted.view.hasFocus)), `line ${await cursorLine()}`);
check('the panel stays open there, with the unsaved comment of the file that was left', (await heads()).join() === 'main.tex=2, unsaved,chapters/a.tex=2,sections/a1.tex=1*' && !fs.readFileSync(main, 'utf8').includes('new remark'), (await heads()).join());
await page.locator('#panel .panel-file', { hasText: 'chapters/a.tex' }).click();
await opened('a.tex');
check('a click on a file heading opens that file', (await docText()).startsWith('\\section{A}'));

// Removing here updates the count; other files untouched
await page.waitForSelector('#panel .panel-remove');
await page.locator('#panel .panel-remove').first().click();
check('removing a comment of this file updates the list', (await page.textContent('#panel h2')) === 'Comments (4)' && (await heads())[1] === 'chapters/a.tex=1*', `${await page.textContent('#panel h2')} ${(await heads()).join()}`);

// A file with no main document, and a Markdown file: the plain list
await page.goto(page.url().replace(/path=[^&]*/, 'path=' + encodeURIComponent(loose)).replace(/&line=\d+/, ''));
await page.waitForFunction(() => !!window.txted);
await page.waitForSelector('#panel .panel-item');
await new Promise((r) => setTimeout(r, 400));
check('a LaTeX file with no main document lists its own comments, with no error shown', (await page.textContent('#panel h2')) === 'Comments (1)' && (await page.locator('#panel .panel-file').count()) === 0 && (await page.locator('.banner-error').count()) === 0);
const md = path.join(S, 'docs', 'paper-' + Date.now() + '.md');
fs.writeFileSync(md, 'A {{ word [[note]] }} here.\n');
await page.goto(page.url().replace(/path=[^&]*/, 'path=' + encodeURIComponent(md)));
await page.waitForFunction(() => !!window.txted);
await page.waitForSelector('#panel .panel-item');
check('a Markdown file is listed as before', (await page.textContent('#panel h2')) === 'Comments (1)' && (await page.locator('#panel .panel-file').count()) === 0);


// The script jumps to another address without waiting: WebKit reports the draft request it cut short.
const unexpected = errors.filter((e) => !/Failed to load resource|api\/draft.*access control checks/.test(e));
check('no unexpected console or page errors', unexpected.length === 0, unexpected.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
