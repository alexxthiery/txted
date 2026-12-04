// A file keeps the way its comments are written: a file from someone who set other
// delimiters reads the same here, and changing the delimiters here loses no comment.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, env, MOD } from '../lib.mjs';

const ANGLE_LINE = '<!-- txted comments: <<TEXT || COMMENT>> -->';
const doc = (name, text) => { const file = path.join(S, 'docs', name); fs.writeFileSync(file, text); return file; };
const theirs = doc('theirs.md', `${ANGLE_LINE}\n# Notes\n\nThe <<estimator || biased?>> is used, and the <<variance || which one>> too. Plain words follow.\n`);

const { browser, page, errors, docText } = await openEditor(theirs);
await page.evaluate(() => { localStorage.setItem('txted.layout', 'split'); localStorage.setItem('txted.panel', 'settings'); localStorage.setItem('txted.sidebar', ''); });
const open = async (file) => { await page.goto(txted(file)); await page.waitForSelector('.cm-content'); await page.waitForSelector('.settings-file'); };
const chips = () => page.locator('.cm-cmt-chip').allTextContents();
const fileBox = () => page.locator('.settings-file').innerText();
const select = (needle) => page.evaluate((a) => { const { view } = window.txted; const i = view.state.doc.toString().indexOf(a); view.focus(); view.dispatch({ selection: { anchor: i, head: i + a.length } }); }, needle);
const comment = async (needle, body) => { await select(needle); await page.keyboard.press(`${MOD}+k`); await page.keyboard.type(body); await page.keyboard.press('Enter'); };
const setDelimiters = async (open_, mid, close) => {
  for (const [index, value] of [open_, mid, close].entries()) await page.locator('#panel input.mono').nth(index).fill(value);
  await page.click('.settings-save');
  await page.waitForFunction(() => document.querySelector('#panel > .settings-status').textContent.startsWith('Saved'));
};
const banners = () => page.locator('#banners').innerText();

// A file from a colleague who set other delimiters, on a machine with the defaults
await open(theirs);
await page.waitForSelector('#preview .pv-note');
check('their comments show as comments, and the example in the syntax line is not one', (await chips()).join('|') === 'biased?|which one', (await chips()).join('|'));
const preview = await page.locator('#preview').innerText();
check('the preview shows their comments as notes, and nothing of the line', (await page.locator('#preview .pv-note').allTextContents()).join('|') === 'biased?|which one' && !preview.includes('txted comments') && !preview.includes('<<'), preview.slice(0, 200));
check('Settings says how this file writes its comments and why, and offers to rewrite them', /Comments are written <<TEXT \|\| COMMENT>>: as its syntax line says\./.test(await fileBox()) && /Rewrite them as \{\{ TEXT \[\[COMMENT\]\] \}\}/.test(await fileBox()), await fileBox());

await comment('Plain words', 'added here');
check('a comment added here is written their way, so the file stays in one syntax', (await docText()).includes('<<Plain words || added here>>') && !(await docText()).includes('{{'), await docText());
check('the file on disk is read by "txted comments" with its own syntax', JSON.parse(txted('comments', theirs)).comments.length === 2);

const before = await docText();
await page.click('.settings-rewrite');
const rewritten = await docText();
check('Rewrite puts every comment in the syntax of this machine and takes the line out',
  rewritten === '# Notes\n\nThe {{ estimator [[biased?]] }} is used, and the {{ variance [[which one]] }} too. {{ Plain words [[added here]] }} follow.\n', rewritten);
check('after it the file is like any other here: Settings offers nothing', /Comments are written \{\{ TEXT \[\[COMMENT\]\] \}\}: your setting\./.test(await fileBox()) && (await page.locator('.settings-rewrite').count()) === 0, await fileBox());
await page.evaluate(() => window.txted.view.focus());
await page.keyboard.press(`${MOD}+z`);
check('one undo takes the whole rewrite back', (await docText()) === before, await docText());

// Changing the delimiters on this machine
const mine = doc('mine.md', 'A {{ default [[comment]] }} written before the change.\n');
await open(mine);
await setDelimiters('<<', ' || ', '>>');
check('a file with comments in the default syntax keeps them, untouched, when the delimiters change', (await chips()).join('|') === 'comment' && (await docText()) === fs.readFileSync(mine, 'utf8') && /the default, which its comments are in/.test(await fileBox()), `${await chips()} / ${await fileBox()}`);
check('the new delimiters are saved for this machine', JSON.parse(fs.readFileSync(path.join(env.TXTED_HOME, 'config.json'), 'utf8')).syntax.md.open === '<<');

const fresh = doc('fresh.md', '---\ntitle: Fresh\n---\n\n# Fresh\n\nNo comment in this file yet.\n');
await open(fresh);
check('a file without comments says so', /No comments yet\. The first one is written with your setting\./.test(await fileBox()), await fileBox());
await comment('No comment', 'now there is');
check('its first comment is written with the new delimiters, and the file says so in a line after the front matter',
  (await docText()) === `---\ntitle: Fresh\n---\n${ANGLE_LINE}\n\n# Fresh\n\n<<No comment || now there is>> in this file yet.\n`, await docText());
await page.evaluate(() => { const { view } = window.txted; view.focus(); view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf('No comment') + 2 } }); });
await page.keyboard.press(`${MOD}+Shift+K`);
check('removing the last comment removes the line with it: the file is as it was', (await docText()) === fs.readFileSync(fresh, 'utf8'), await docText());

const byHand = doc('by-hand.md', 'A <<word || typed by hand>> with no line.\n');
await open(byHand);
check('a file written by hand with the delimiters of this machine is read with them', (await chips()).join('|') === 'typed by hand');
await setDelimiters('((', ' :: ', '))');
check('when the delimiters change again, the open file gets the line that keeps its comments readable, and says what happened',
  (await docText()) === `${ANGLE_LINE}\nA <<word || typed by hand>> with no line.\n` && (await chips()).join('|') === 'typed by hand' && /keeps the way its comments are written/.test(await banners()), `${await docText()} / ${await banners()}`);
check('Settings now offers to rewrite it with the newest delimiters', /Rewrite them as \(\(TEXT :: COMMENT\)\)/.test(await fileBox()), await fileBox());

// A syntax line that cannot be read
const broken = doc('broken.md', '# Title\n<!-- txted comments: <<TEXT>> -->\n\nSome plain words here.\n');
await open(broken);
check('a syntax line that cannot be read is reported, with its line number', /Line 2 says how comments are written in this file, but cannot be read/.test(await banners()), await banners());
await comment('plain words', 'not written');
check('and no comment is written until it is corrected: the box says why', (await page.locator('.popup-problem').textContent()).includes('Line 2') && (await docText()) === fs.readFileSync(broken, 'utf8'));
await page.keyboard.press('Escape');
await page.evaluate(() => { const { view } = window.txted; const at = view.state.doc.toString().indexOf('>> -->'); view.dispatch({ changes: { from: at, insert: ' || COMMENT' } }); });
await page.waitForFunction(() => !document.querySelector('#banners').innerText.includes('cannot be read'));
check('correcting the line clears the report', !(await banners()).includes('cannot be read'), await banners());

check('no console or page errors', errors.length === 0, errors.join(' | '));
await browser.close();
process.exit(failed() ? 1 : 0);
