// The comment box: adding, editing and removing a comment with keys and buttons.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, env, MOD } from '../lib.mjs';

const md = path.join(S, 'docs', 'simple.md');
const ORIGINAL = 'The estimator is asymptotically unbiased under H0.\n\nAnother {{ old [[first remark]] }} line with plain words here.\n';
fs.writeFileSync(md, ORIGINAL);
let { browser, page, errors, docText } = await openEditor(md);
const popup = () => page.locator('.popup').count();
const select = (needle) => page.evaluate((a) => { const { view } = window.txted; const i = view.state.doc.toString().indexOf(a); view.focus(); view.dispatch({ selection: { anchor: i, head: i + a.length } }); }, needle);
const pointIn = (needle) => page.evaluate((a) => { const { view } = window.txted; const i = view.state.doc.toString().indexOf(a) + Math.floor(a.length / 2); const c = view.coordsAtPos(i); return { x: c.left + 1, y: (c.top + c.bottom) / 2 }; }, needle);
const buttons = () => page.locator('.popup button').allTextContents();
const focused = () => page.evaluate(() => window.txted.view.hasFocus);

check('existing comment shows as a chip with its text only', (await page.locator('.cm-cmt-chip').allTextContents()).join('|') === 'first remark');

await select('asymptotically unbiased');
await page.keyboard.press(`${MOD}+k`);
check('box has a text field and exactly Cancel and Add', JSON.stringify(await buttons()) === '["Cancel","Add"]' && (await page.locator('.popup textarea').count()) === 1 && (await page.locator('.popup-categories').count()) === 0, JSON.stringify(await buttons()));
await page.screenshot({ path: path.join(S, 'simple-popup.png') });
await page.keyboard.press('Enter');
check('Enter with an empty comment is refused with a message', (await popup()) === 1 && (await page.textContent('.popup-problem')) === 'Type a comment first.' && (await docText()) === ORIGINAL);
await page.keyboard.type('needs a proof');
await page.keyboard.press('Enter');
check('Enter adds the comment, without any tag', (await docText()).startsWith('The estimator is {{ asymptotically unbiased [[needs a proof]] }} under H0.') && (await popup()) === 0 && await focused(), await docText());

let before = await docText();
await select('plain words');
await page.keyboard.press(`${MOD}+k`);
await page.keyboard.type('never added');
await page.keyboard.press('Escape');
check('Esc cancels: nothing written, focus back in the editor', (await docText()) === before && (await popup()) === 0 && await focused());

await select('plain words');
await page.keyboard.press(`${MOD}+k`);
await page.keyboard.type('never added');
await page.click('.popup button:has-text("Cancel")');
check('Cancel button cancels', (await docText()) === before && (await popup()) === 0 && await focused());

await select('plain words');
let p = await pointIn('plain words');
await page.mouse.click(p.x, p.y, { button: 'right' });
await page.keyboard.type('added by mouse');
await page.click('.popup button:has-text("Add")');
check('right-click then Add button adds the comment', (await docText()).includes('{{ plain words [[added by mouse]] }} here.') && (await popup()) === 0, await docText());

// Keyboard reach of the buttons: Tab from the text field, Esc from a button.
await select('Another');
await page.keyboard.press(`${MOD}+k`);
await page.keyboard.type('via keyboard');
await page.keyboard.press('Tab');
const first = await page.evaluate(() => document.activeElement.textContent);
await page.keyboard.press('Tab');
const second = await page.evaluate(() => document.activeElement.textContent);
check('Tab reaches Cancel then Add', first === 'Cancel' && second === 'Add', first + ',' + second);
await page.keyboard.press('Enter');
check('Enter on the Add button adds', (await docText()).includes('{{ Another [[via keyboard]] }}') && (await popup()) === 0);
before = await docText();
await select('line');
await page.keyboard.press(`${MOD}+k`);
await page.keyboard.press('Tab');
await page.keyboard.press('Escape');
check('Esc works while a button has the focus', (await popup()) === 0 && (await docText()) === before);

// Edit
await page.evaluate(() => { const { view } = window.txted; view.dispatch({ selection: { anchor: 0 } }); });
await page.locator('.cm-cmt-chip', { hasText: 'first remark' }).click();
check('editing shows Remove comment, Cancel, Save and the current text', JSON.stringify(await buttons()) === '["Remove comment","Cancel","Save"]' && (await page.inputValue('.popup textarea')) === 'first remark', JSON.stringify(await buttons()));
await page.screenshot({ path: path.join(S, 'simple-edit.png') });
await page.keyboard.type('second remark');
await page.keyboard.press('Enter');
check('Enter saves the edit', (await docText()).includes('{{ old [[second remark]] }}'));
await page.locator('.cm-cmt-chip', { hasText: 'second remark' }).click();
await page.click('.popup button:has-text("Remove comment")');
check('Remove comment unwraps the text', (await docText()).includes('{{ Another [[via keyboard]] }} old line with'), await docText());

// Panel and color
await page.click('#toolbar-buttons button:has-text("Comments")');
check('comment list shows text and comment, no tag', (await page.locator('#panel .panel-item').count()) === 3 && !(await page.textContent('#panel')).toLowerCase().includes('untagged'));
await page.click('#toolbar-buttons button:has-text("Settings")');
check('settings offer one comment color and no categories', (await page.locator('#panel input[type="color"]').count()) === 1 && !(await page.textContent('#panel')).includes('Categor'));
await page.locator('#panel input[type="color"]').evaluate((input) => { input.value = '#0088cc'; input.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('.settings-save');
await page.waitForFunction(() => document.querySelector('.settings-status').textContent.startsWith('Saved'));
const cssColor = await page.evaluate(() => getComputedStyle(document.querySelector('.cm-cmt-chip')).getPropertyValue('--cmt').trim());
const saved = JSON.parse(fs.readFileSync(path.join(env.TXTED_HOME, 'config.json'), 'utf8'));
check('a new color applies at once and is saved', cssColor === '#0088cc' && saved.color === '#0088cc' && saved.version === 2 && !('categories' in saved), cssColor + ' ' + JSON.stringify(saved.color));
await page.screenshot({ path: path.join(S, 'simple-clean.png') });
await page.evaluate(() => window.txted.view.focus());
await page.keyboard.press(`${MOD}+s`);
await page.waitForFunction(() => document.getElementById('file-state').textContent === 'Saved');
const listed = JSON.parse(txted('comments', md)).comments;
check('txted comments lists line, text, comment and no tag', listed.length === 3 && JSON.stringify(Object.keys(listed[0])) === '["line","text","comment"]' && listed[0].comment === 'needs a proof', JSON.stringify(listed[0]));
check('no console or page errors (markdown)', errors.length === 0, errors.join(' | '));
await browser.close();

// LaTeX
const tex = path.join(S, 'docs', 'simple.tex');
fs.writeFileSync(tex, 'We have $x = \\frac{a}{\\sqrt{b}}$ here.\n');
({ browser, page, errors, docText } = await openEditor(tex));
await page.evaluate(() => { const { view } = window.txted; const a = '\\frac{a}{\\sqrt{b}}'; const i = view.state.doc.toString().indexOf(a); view.focus(); view.dispatch({ selection: { anchor: i, head: i + a.length } }); });
await page.keyboard.press(`${MOD}+k`);
await page.keyboard.type('check the sign');
await page.keyboard.press('Enter');
check('latex comment has no tag either, and comes with the definition of its macro', (await docText()) === '\\providecommand{\\cmt}[2]{#1}% txted: the paper builds with comments in it\nWe have $x = \\cmt{\\frac{a}{\\sqrt{b}}}{check the sign}$ here.\n', await docText());
check('no console or page errors (latex)', errors.length === 0, errors.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
