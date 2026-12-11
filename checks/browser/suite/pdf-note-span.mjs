// The note of a comment that runs over several source lines marks all of its text in the PDF, built or not. Needs TeX.
// TeX records the text of a built comment under the line the comment ends on: looked up at the line it starts on,
// the note sat beside the paragraph before, and its band covered one typeset line.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, MOD } from '../lib.mjs';

const folder = path.join(S, 'docs', 'note-span');
fs.mkdirSync(folder);
const paper = path.join(folder, 'paper.tex');
const sentence = (name) => `${name} sentence, with enough ordinary words in it to fill most of a line of the page.`;
const paragraph = (name) => [1, 2, 3, 4].map((n) => sentence(`${name} ${n}`)).join('\n');
fs.writeFileSync(paper, ['\\documentclass{article}', '\\begin{document}', paragraph('Before'), '', `\\cmt{${paragraph('Commented')}}{why this}`, '', paragraph('Plain'), '', paragraph('After'), '\\end{document}', ''].join('\n'));

const { browser, page, errors } = await openEditor(paper);
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('txted.layout', 'split'); });
await page.reload();
await page.waitForSelector('.pdf-page canvas', { timeout: 60000 });
const builds = [];
page.on('request', (r) => { if (r.url().includes('/api/latex/build')) builds.push(r.url()); });

// Tops and bottoms of the bands, down the page, and the top of the note (px).
const drawn = (body) => page.evaluate((wanted) => {
  const note = [...document.querySelectorAll('.pdf-note')].find((n) => n.querySelector('.pdf-note-body').textContent === wanted);
  return { note: note ? note.getBoundingClientRect().top : null, bands: [...document.querySelectorAll('.pdf-note-band')].map((b) => { const r = b.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, lit: b.classList.contains('lit') }; }).sort((a, b) => a.top - b.top) };
}, body);
// Where the first typeset line of a source line is: the mark of the cursor put on it.
const markOf = async (needle) => {
  await page.evaluate((text) => { const { view } = window.txted; const i = view.state.doc.toString().indexOf(text); view.focus(); view.dispatch({ selection: { anchor: i } }); }, needle);
  await page.waitForFunction((before) => { const m = document.querySelector('.pdf-mark'); return m && m.getBoundingClientRect().top !== before; }, await page.evaluate(() => document.querySelector('.pdf-mark')?.getBoundingClientRect().top ?? null), { timeout: 15000 }).catch(() => {});
  return page.evaluate(() => { const r = document.querySelector('.pdf-mark').getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
};

await page.waitForSelector('.pdf-note-band', { timeout: 15000 });
const plain = await markOf('Plain 1');
const before = await markOf('Before 1');
let now = await drawn('why this');
check('the note of a built comment over four lines has a band on each typeset line of its text, between the paragraphs around it',
  now.bands.length >= 4 && now.bands[0].top > before.bottom && now.bands.at(-1).bottom <= plain.top + 2, JSON.stringify({ before, plain, now }));
check('the note is level with the first of them', Math.abs(now.note - now.bands[0].top) <= 3, JSON.stringify(now));
const inside = await markOf('Commented 3');
check('the cursor on a line inside the comment is marked on the comment, not on the paragraph before', inside.top >= now.bands[0].top - 3 && inside.bottom <= now.bands.at(-1).bottom + 3, JSON.stringify({ inside, bands: now.bands }));
await page.locator('.pdf-note').hover();
check('under the pointer the note lights every band', (await drawn('why this')).bands.every((band) => band.lit));
await page.mouse.move(5, 300);

// A comment typed on a paragraph, not saved: marked at once on all of it, in the PDF as it is.
const after = await markOf('After 1');
await page.evaluate(() => { const { view } = window.txted; const text = view.state.doc.toString(); view.focus(); view.dispatch({ selection: { anchor: text.indexOf('Plain 1'), head: text.indexOf('After 1') - 2 } }); });
await page.keyboard.press(`${MOD}+k`);
await page.keyboard.type('and this');
await page.keyboard.press('Enter');
await page.waitForFunction(() => document.querySelectorAll('.pdf-note').length === 2, null, { timeout: 8000 }).catch(() => {});
await page.waitForFunction((count) => document.querySelectorAll('.pdf-note-band').length > count, now.bands.length, { timeout: 8000 }).catch(() => {});
const both = await drawn('and this');
const fresh = both.bands.filter((band) => band.top >= plain.top - 3);
check('a comment just typed on a paragraph of four lines has a band on each typeset line of it, with no build',
  fresh.length >= 4 && fresh.at(-1).bottom <= after.top + 2 && Math.abs(both.note - fresh[0].top) <= 3 && builds.length === 0, JSON.stringify({ plain, after, both, builds: builds.length }));

check('no console or page errors', errors.length === 0, errors.join(' | '));
await browser.close();
process.exit(failed() ? 1 : 0);
