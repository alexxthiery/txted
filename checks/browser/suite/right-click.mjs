// Right-click on a selection opens the comment box; elsewhere the browser menu is left alone.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted } from '../lib.mjs';

const md = path.join(S, 'docs', 'rightclick.md');
const ORIGINAL = 'The estimator is asymptotically unbiased under H0.\n\nAnother {{ old [[note: remark]] }} line with plain words.\n';
fs.writeFileSync(md, ORIGINAL);
const { browser, page, errors, docText } = await openEditor(md);
const popup = () => page.locator('.popup').count();
const select = (needle) => page.evaluate((a) => { const { view } = window.txted; const i = view.state.doc.toString().indexOf(a); view.focus(); view.dispatch({ selection: { anchor: i, head: i + a.length } }); }, needle);
// Screen point in the middle of `needle`.
const pointIn = (needle) => page.evaluate((a) => { const { view } = window.txted; const i = view.state.doc.toString().indexOf(a) + Math.floor(a.length / 2); const c = view.coordsAtPos(i); return { x: c.left + 1, y: (c.top + c.bottom) / 2 }; }, needle);
const menuPrevented = () => page.evaluate(() => window.lastMenuPrevented);
await page.evaluate(() => document.addEventListener('contextmenu', (e) => { window.lastMenuPrevented = e.defaultPrevented; }));

await select('asymptotically unbiased');
let p = await pointIn('asymptotically unbiased');
await page.mouse.click(p.x, p.y, { button: 'right' });
check('right-click on the selection opens the comment box and suppresses the browser menu', (await popup()) === 1 && (await menuPrevented()) === true);
await page.keyboard.type('needs a proof');
await page.keyboard.press('Enter');
check('the comment is written for the selected text', (await docText()).startsWith('The estimator is {{ asymptotically unbiased [[needs a proof]] }} under H0.'), await docText());

const before = await docText();
await page.evaluate(() => { const { view } = window.txted; const d = view.state.doc.toString(); const i = d.indexOf('{{ old') + 3; view.focus(); view.dispatch({ selection: { anchor: i, head: i + 3 } }); });
p = await pointIn('old');
await page.mouse.click(p.x, p.y, { button: 'right' });
await page.waitForSelector('.popup', { timeout: 2000 }).catch(() => {}); // the box may open a moment after the click
check('right-click on a selection inside a comment opens it for editing', (await popup()) === 1 && (await page.inputValue('.popup textarea')) === 'note: remark');
await page.keyboard.press('Escape');
check('Esc leaves the text untouched', (await docText()) === before && (await popup()) === 0);

// Last, the clicks that leave the browser's own menu alone: in a headless WebKit that menu stays open
// and swallows the right-click after it.
await select('plain words');
p = await pointIn('Another');
await page.mouse.click(p.x, p.y, { button: 'right' });
check('right-click outside the selection leaves the browser menu alone', (await popup()) === 0 && (await menuPrevented()) === false);

await page.evaluate(() => { const { view } = window.txted; view.focus(); view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf('plain') + 2 } }); });
p = await pointIn('plain');
await page.mouse.click(p.x, p.y, { button: 'right' });
check('right-click with nothing selected leaves the browser menu alone', (await popup()) === 0 && (await menuPrevented()) === false);
check('no console or page errors', errors.length === 0, errors.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
