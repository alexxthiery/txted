// A comment on text selected in the Markdown preview: the comment key, a right-click and the toolbar button put
// it on the source text the selection stands for, widened to whole words, formulas and bold text; what cannot be
// matched to the source is refused with the reason, and nothing is written.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, MOD } from '../lib.mjs';

const md = path.join(S, 'docs', 'preview-comment.md');
const SOURCE = [
  '# Notes {#sec:notes}', '',
  'The estimator is asymptotically unbiased under the null, with rate $\\frac{a}{\\sqrt{b}}$ overall.', '',
  'A paragraph with **bold words** and a [link text](https://example.org/page) in it, then the end.', '',
  '- first item of the list', '', '- second item, with blank lines between', '',
  '| Asset | Volatility |', '|---|---:|', '| bonds | 7.0% |', '',
  '$$', 'E', '=', 'mc^2', '$$', '',
  '::: {.theorem title="Main result"}', 'The claim holds for all $n$.', ':::', '',
  'An {{ old remark [[keep]] }} stays.', '',
].join('\n');
fs.writeFileSync(md, SOURCE);

const { browser, page, errors, docText } = await openEditor(md);
await page.evaluate(() => localStorage.setItem('txted.layout', 'split'));
await page.reload();
await page.waitForSelector('#preview .pv-block .katex');
const popup = () => page.locator('.popup').count();
const hint = async () => (await page.locator('.banner-info').count()) ? page.locator('.banner-info span').first().textContent() : '';
const highlighted = () => page.evaluate(() => (window.CSS?.highlights?.has('pv-chosen') ? [...window.CSS.highlights.get('pv-chosen')].map((range) => range.toString()).join('|') : null));

// The preview is redrawn a moment after the text changes: it is in step when it draws as many comments as the text has.
const inStep = () => page.waitForFunction(() => document.querySelectorAll('#preview .pv-cmt').length === window.txted.view.state.doc.toString().split('{{ ').length - 1, null, { timeout: 3000 }).catch(() => {});

// Select in the preview from the first occurrence of `from` to the end of the first occurrence of `to` (after it),
// as text; `skipStart` and `skipEnd` leave out that many characters, to cut a word. The focus is taken off the editor,
// as a click in the preview does.
const select = async (from, to = from, skipStart = 0, skipEnd = 0) => (await inStep(), page.evaluate(([a, b, s, e]) => {
  const walker = document.createTreeWalker(document.getElementById('preview'), NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let started = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement.closest('.katex, .pv-note')) continue;
    if (!started && node.data.includes(a)) { range.setStart(node, node.data.indexOf(a) + s); started = true; }
    if (started && node.data.includes(b)) { range.setEnd(node, node.data.indexOf(b) + b.length - e); break; }
  }
  document.activeElement.blur();
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  return selection.toString();
}, [from, to, skipStart, skipEnd]));
// The same, for an element and all that is in it.
const selectAll = async (selector) => (await inStep(), page.evaluate((sel) => {
  const range = document.createRange();
  range.selectNodeContents(document.querySelector(sel));
  document.activeElement.blur();
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}, selector));
const comment = async (body) => {
  await page.keyboard.press(`${MOD}+k`);
  await page.waitForSelector('.popup', { timeout: 2000 }).catch(() => {});
  if ((await popup()) === 0) return false;
  await page.keyboard.type(body);
  await page.keyboard.press('Enter');
  return true;
};
const shown = (text) => page.waitForFunction((wanted) => [...document.querySelectorAll('#preview .pv-cmt')].some((mark) => mark.textContent === wanted), text, { timeout: 3000 }).then(() => true, () => false);

// The gesture itself, with the mouse: drag over two words, then the comment key.
const ends = await page.evaluate(() => {
  const walker = document.createTreeWalker(document.getElementById('preview'), NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const at = node.data.indexOf('asymptotically unbiased');
    if (at === -1) continue;
    const range = document.createRange();
    range.setStart(node, at); range.setEnd(node, at + 'asymptotically unbiased'.length);
    const box = range.getBoundingClientRect();
    return { left: box.left + 1, right: box.right - 1, y: box.top + box.height / 2 };
  }
  return null;
});
await page.mouse.move(ends.left, ends.y);
await page.mouse.down();
await page.mouse.move((ends.left + ends.right) / 2, ends.y, { steps: 4 });
await page.mouse.move(ends.right, ends.y, { steps: 4 });
await page.mouse.up();
await page.keyboard.press(`${MOD}+k`);
await page.waitForSelector('.popup', { timeout: 2000 }).catch(() => {});
check('text dragged over in the preview, then the comment key: the comment box opens', (await popup()) === 1);
check('while the comment is typed, the text it will be on is highlighted', (await highlighted()) === 'asymptotically unbiased', String(await highlighted()));
await page.keyboard.type('needs a proof');
await page.keyboard.press('Enter');
check('the comment is written on that text of the source', (await docText()).includes('is {{ asymptotically unbiased [[needs a proof]] }} under'), (await docText()).slice(20, 120));
check('and drawn in the preview, the highlight gone', (await shown('asymptotically unbiased')) && (await highlighted()) === null);
await page.keyboard.press(`${MOD}+z`);
check('one undo takes it back', (await docText()) === SOURCE);

await select('under the null', 'under the null', 2, 2);
check('a selection that cuts words is widened to them', (await comment('which null')) && (await docText()).includes('{{ under the null [[which null]] }}'), (await docText()).slice(20, 140));

await select('bold', 'words', 1, 0);
check('one that cuts bold text takes all of it, markers included', (await comment('why bold')) && (await docText()).includes('with {{ **bold words** [[why bold]] }} and'), (await docText()).slice(130, 230));

await select('link', 'text');
check('a link is commented as a whole, not its address', (await comment('dead link')) && (await docText()).includes('a {{ [link text](https://example.org/page) [[dead link]] }} in it'), (await docText()).slice(150, 290));

await inStep();
await page.evaluate(() => {
  const formula = document.querySelector('#preview .pv-block p .katex');
  const text = [...formula.closest('p').childNodes].find((node) => node.nodeType === 3 && node.data.includes('rate'));
  const range = document.createRange();
  range.setStart(text, text.data.indexOf('rate'));
  range.setEnd(formula.querySelector('.katex-html').firstChild, 0); // somewhere inside the drawn formula
  document.activeElement.blur();
  window.getSelection().removeAllRanges();
  window.getSelection().addRange(range);
});
check('a selection that ends inside a formula takes the whole formula', (await comment('units')) && (await docText()).includes('with {{ rate $\\frac{a}{\\sqrt{b}}$ [[units]] }} overall.'), (await docText()).slice(60, 190));

await selectAll('#preview .pv-math');
const headings = await page.locator('#preview h1').count();
check('a displayed formula is commented as a whole', (await comment('derive')) && (await docText()).includes('{{ $$\nE\n=\nmc^2\n$$ [[derive]] }}'), (await docText()).slice(-230, -90));
await page.waitForSelector('#preview .pv-math .pv-cmt .katex', { timeout: 3000 }).catch(() => {});
check('and stays a formula in the preview: its "=" line makes no heading of it', (await page.locator('#preview .pv-math .pv-cmt .katex').count()) === 1 && (await page.locator('#preview h1').count()) === headings);

await select('7.0%');
check('text of a table cell, with its sign', (await comment('source')) && (await docText()).includes('| bonds | {{ 7.0% [[source]] }} |'), (await docText()).slice(-330, -200));

await select('second item');
check('text of a list item that has blank lines around it', (await comment('merge')) && (await docText()).includes('- {{ second item [[merge]] }}, with blank lines between'));

let before = await docText();
await select('Asset', 'Volatility');
await page.keyboard.press(`${MOD}+k`);
check('a selection over two cells is refused with the reason, and nothing is written', (await popup()) === 0 && (await hint()).startsWith('Select text inside one paragraph') && (await docText()) === before, await hint());
await select('Main', 'result');
await page.keyboard.press(`${MOD}+k`);
check('so is the title of a box, which is made from its attributes', (await popup()) === 0 && (await hint()).includes('cannot be matched to the text of the file') && (await docText()) === before, await hint());
await select('first item', 'second');
await page.keyboard.press(`${MOD}+k`);
check('and a selection over two list items', (await popup()) === 0 && (await hint()).startsWith('Select text inside one paragraph') && (await docText()) === before, await hint());

await select('old remark', 'old remark', 0, 4);
await page.keyboard.press(`${MOD}+k`);
await page.waitForSelector('.popup', { timeout: 2000 }).catch(() => {});
check('a selection inside a comment opens that comment', (await popup()) === 1 && (await page.inputValue('.popup textarea')) === 'keep');
await page.keyboard.press('Escape');

// Right-click and toolbar button.
await page.evaluate(() => document.addEventListener('contextmenu', (event) => { window.lastMenuPrevented = event.defaultPrevented; }));
const middleOf = () => page.evaluate(() => { const box = window.getSelection().getRangeAt(0).getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2 }; });
await select('claim holds');
let point = await middleOf();
await page.mouse.click(point.x, point.y, { button: 'right' });
await page.waitForSelector('.popup', { timeout: 2000 }).catch(() => {});
check('a right-click on the selection opens the comment box, not the browser menu', (await popup()) === 1 && (await page.evaluate(() => window.lastMenuPrevented)) === true);
await page.keyboard.type('for which n');
await page.keyboard.press('Enter');
check('and writes the comment, here inside a box', (await docText()).includes('The {{ claim holds [[for which n]] }} for all $n$.'));
await select('then the end.');
await page.locator('#toolbar-buttons button:text-is("Comment")').click();
await page.waitForSelector('.popup', { timeout: 2000 }).catch(() => {});
check('the toolbar button comments on the selection of the preview', (await popup()) === 1);
await page.keyboard.type('weak ending');
await page.keyboard.press('Enter');
check('the full stop at the end of a paragraph can be part of it', (await docText()).includes('in it, {{ then the end. [[weak ending]] }}\n'), (await docText()).slice(230, 330));

// With the source hidden.
await page.locator('#toolbar-buttons button:text-is("Preview")').click();
await select('first item');
check('with the source hidden too', (await comment('rename')) && (await docText()).includes('- {{ first item [[rename]] }} of the list') && (await shown('first item')));

// Last, the click that leaves the browser's own menu alone: in a headless WebKit that menu stays open and
// swallows the click after it.
await inStep();
before = await docText();
await page.evaluate(() => window.getSelection().removeAllRanges());
point = await page.evaluate(() => { const box = document.querySelector('#preview h1').getBoundingClientRect(); return { x: box.left + 30, y: box.top + box.height / 2 }; });
await page.mouse.click(point.x, point.y, { button: 'right' });
await page.waitForTimeout(300);
check('a right-click with nothing selected is left to the browser', (await popup()) === 0 && (await page.evaluate(() => window.lastMenuPrevented)) === false && (await docText()) === before);

check('no console or page errors', errors.length === 0, errors.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
