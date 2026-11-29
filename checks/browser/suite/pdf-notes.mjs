// Comments shown as notes beside the PDF: placing, editing, removing, staying through a rebuild. Needs TeX.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, MOD } from '../lib.mjs';

const proj = path.join(S, 'docs', 'notes-' + Date.now());
fs.mkdirSync(path.join(proj, 'sections'), { recursive: true });
const main = path.join(proj, 'main.tex');
const one = path.join(proj, 'sections', 'one.tex');
const para = (n) => `Paragraph ${n} has some ordinary words that fill the line and wrap around to the next one for sure.\n`;
const paras = (from, to) => Array.from({ length: to - from + 1 }, (_, k) => para(from + k)).join('\n');
fs.writeFileSync(main, `\\documentclass{article}\n\\begin{document}\n\\section{Main}\nAn \\cmt{opening}{too long?} sentence here.\n\n${paras(1, 6)}\nFirst \\cmt{neighbour}{note A, on one line}.\n\nSecond \\cmt{neighbour}{note B, right below, with a longer text that runs over several lines of the narrow column}.\n\nThird \\cmt{neighbour}{note C}.\n\n${paras(7, 22)}\nA plain target sentence to comment later.\n\n${paras(23, 26)}\n\\input{sections/one}\n\\end{document}\n`);
fs.writeFileSync(one, `\\section{One}\n${para(7)}\nDeep \\cmt{formula}{check the factor} here.\n`);

const { browser, page, errors, docText } = await openEditor(main);
const builds = [];
page.on('request', (r) => { if (r.url().includes('/api/latex/build')) builds.push(Date.now()); });
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('txted.layout', 'split'); });
await page.reload();
await page.waitForSelector('.pdf-page canvas', { timeout: 40000 });
const frames = (n = 6) => page.evaluate((count) => new Promise((resolve) => { let i = 0; const step = () => (++i >= count ? resolve() : requestAnimationFrame(step)); requestAnimationFrame(step); }), n);
const notes = () => page.locator('.pdf-note').evaluateAll((list) => list.map((n) => n.querySelector('.pdf-note-body').textContent));
const waitNotes = (n) => page.waitForFunction((count) => document.querySelectorAll('.pdf-note').length === count, n, { timeout: 8000 }).catch(() => {});
const opened = (name) => page.waitForFunction((n) => document.title.replace('* ', '').startsWith(n) && !!window.txted, name);
// For each note: its top, its bottom, and the top of the band over its line (px, in the page).
const geometry = () => page.evaluate(() => [...document.querySelectorAll('.pdf-note')].map((note) => { const band = note.previousElementSibling.getBoundingClientRect(); const box = note.getBoundingClientRect(); const pageBox = note.parentElement.getBoundingClientRect(); return { body: note.querySelector('.pdf-note-body').textContent.slice(0, 8), top: Math.round(box.top), bottom: Math.round(box.bottom), line: Math.round(band.top), left: Math.round(box.left - pageBox.right), width: Math.round(box.width) }; }));

await waitNotes(5);
check('every comment of the paper has a note beside the PDF, other files included', (await notes()).join('|') === 'too long?|note A, on one line|note B, right below, with a longer text that runs over several lines of the narrow column|note C|check the factor', (await notes()).join('|'));
let g = await geometry();
check('a note sits beside the page, level with the line it is about', g[0].left >= 8 && g[0].left <= 20 && g[0].width >= 140 && g[0].width <= 210 && Math.abs(g[0].top - g[0].line) <= 3 && Math.abs(g[1].top - g[1].line) <= 3 && Math.abs(g[4].top - g[4].line) <= 3, JSON.stringify(g));
check('a collapsed note is small: two lines of comment at most', g.every((n) => n.bottom - n.top <= 46), JSON.stringify(g.map((n) => n.bottom - n.top)));
check('notes on neighbouring lines are stacked without overlap, in the order of the lines, and stay close', g[2].top >= g[1].bottom + 4 && g[3].top >= g[2].bottom + 4 && g[2].top >= g[2].line - 3 && g[3].top - g[3].line < 90, JSON.stringify(g.slice(1, 4)));
check('the pages give room to the notes: nothing is cut off at the right', await page.evaluate(() => { const pane = document.getElementById('preview').getBoundingClientRect(); return [...document.querySelectorAll('.pdf-note')].every((n) => n.getBoundingClientRect().right <= pane.right); }));
await page.screenshot({ path: path.join(S, 'notes.png') });

await page.locator('.pdf-note').nth(2).hover();
await frames(3);
check('under the pointer a note opens: the commented text and the whole comment, and its line lights up', await page.evaluate(() => { const n = document.querySelectorAll('.pdf-note')[2]; return getComputedStyle(n.querySelector('.pdf-note-quote')).display === 'block' && n.scrollHeight <= n.clientHeight + 1 && n.previousElementSibling.classList.contains('lit'); }));
await page.mouse.move(5, 300);

// Adding a comment: the note appears without a build
const buildsBefore = builds.length;
await page.evaluate(() => { window.__t = null; new MutationObserver((records, observer) => { if ([...document.querySelectorAll('.pdf-note-body')].some((n) => n.textContent === 'fresh remark')) { window.__t = performance.now() - window.__start; observer.disconnect(); } }).observe(document.getElementById('preview'), { childList: true, subtree: true }); });
await page.evaluate(() => { const { view } = window.txted; const i = view.state.doc.toString().indexOf('plain target'); view.focus(); view.dispatch({ selection: { anchor: i, head: i + 12 } }); });
await page.keyboard.press(`${MOD}+k`);
await page.keyboard.type('fresh remark');
await page.evaluate(() => { window.__start = performance.now(); });
await page.keyboard.press('Enter');
await waitNotes(6);
const addMs = await page.evaluate(() => Math.round(window.__t));
check('a comment added in the source shows as a note at once, with no build', (await notes()).includes('fresh remark') && builds.length === buildsBefore && addMs < 400, `${addMs} ms, builds ${builds.length - buildsBefore}`);
console.log(`      note on screen ${addMs} ms after Enter`);
g = await geometry();
const fresh = g.find((n) => n.body === 'fresh re');
check('the new note is level with its line', fresh && Math.abs(fresh.top - fresh.line) <= 3, JSON.stringify(fresh));

// Click a note: amend, then remove
await page.locator('.pdf-note', { hasText: 'fresh remark' }).click();
await page.waitForSelector('.popup textarea');
check('a click on a note opens the comment box on it, with its text and a Remove button', (await page.inputValue('.popup textarea')) === 'fresh remark' && (await page.locator('.popup button', { hasText: 'Remove comment' }).count()) === 1);
await page.keyboard.press(`${MOD}+a`);
await page.keyboard.type('amended remark');
await page.keyboard.press('Enter');
await page.waitForFunction(() => [...document.querySelectorAll('.pdf-note-body')].some((n) => n.textContent === 'amended remark'), null, { timeout: 4000 }).catch(() => {});
check('amending the comment there updates the note and the source', (await notes()).includes('amended remark') && !(await notes()).includes('fresh remark') && (await docText()).includes('\\cmt{plain target}{amended remark}'));
await page.locator('.pdf-note', { hasText: 'note C' }).click();
await page.waitForSelector('.popup textarea');
await page.locator('.popup button', { hasText: 'Remove comment' }).click();
await waitNotes(5);
check('removing a comment from its note removes the note and unwraps the text', !(await notes()).includes('note C') && (await docText()).includes('Third neighbour.') && builds.length === buildsBefore, (await notes()).join('|'));
await page.keyboard.press(`${MOD}+z`);
await waitNotes(6);
check('undo brings the comment and its note back', (await notes()).includes('note C'));

// Toggle, zoom
const pageWidth = () => page.evaluate(() => Math.round(document.querySelector('.pdf-page').getBoundingClientRect().width));
const withNotes = await pageWidth();
await page.locator('.pdf-notes-toggle').click();
await waitNotes(0);
await frames();
check('the Notes button hides the notes and gives the width back to the page', (await page.locator('.pdf-note').count()) === 0 && (await pageWidth()) > withNotes + 150 && (await page.locator('.pdf-note-band').count()) === 0, `${withNotes} -> ${await pageWidth()}`);
await page.reload();
await page.waitForSelector('.pdf-page canvas', { timeout: 40000 });
await new Promise((r) => setTimeout(r, 700));
check('hidden notes stay hidden after a reload', (await page.locator('.pdf-note').count()) === 0);
await page.locator('.pdf-notes-toggle').click();
await waitNotes(6);
await page.locator('.pdf-zoom button', { hasText: '+' }).click();
await new Promise((r) => setTimeout(r, 600));
g = await geometry();
check('after zooming, notes are still level with their lines', Math.abs(g[0].top - g[0].line) <= 3 && Math.abs(g[1].top - g[1].line) <= 3, JSON.stringify(g.slice(0, 2)));
await page.locator('.pdf-zoom button').nth(1).click();

// Save: the PDF is rebuilt, notes stay right
await page.evaluate(() => window.txted.view.focus());
await page.evaluate(() => {
  window.__seen = { notes: [], widths: [], tops: [], on: true };
  const pane = document.getElementById('preview');
  const tick = () => { if (!window.__seen.on) return; window.__seen.notes.push(document.querySelectorAll('.pdf-note').length); window.__seen.widths.push(Math.round(document.querySelector('.pdf-page').getBoundingClientRect().width)); window.__seen.tops.push(Math.round(pane.scrollTop)); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
const rebuilt = page.waitForResponse((response) => response.url().includes('/api/latex/build'), { timeout: 15000 });
await page.keyboard.press(`${MOD}+s`);
await rebuilt;
await frames(45); // the new PDF is loaded and its lines located: this is when notes used to vanish
await page.waitForFunction(() => document.querySelector('.pdf-badge.done'), null, { timeout: 15000 }).catch(async () => console.log('NO REBUILD:', JSON.stringify(await page.evaluate(() => [document.getElementById('file-state').textContent, document.querySelector('.pdf-badge').textContent, document.querySelector('.pdf-status').innerText.slice(0, 200), document.activeElement.className.slice(0, 40), document.querySelectorAll('.popup').length]))));
await waitNotes(6);
await frames(10);
g = await geometry();
const seen = await page.evaluate(() => { window.__seen.on = false; return window.__seen; });
const spread = (list) => Math.max(...list) - Math.min(...list);
check('while the PDF is rebuilt the notes stay: none vanishes, the pages keep their width, nothing scrolls', seen.notes.length > 20 && spread(seen.notes) === 0 && spread(seen.widths) === 0 && spread(seen.tops) === 0, JSON.stringify({ frames: seen.notes.length, notes: [...new Set(seen.notes)], widths: [...new Set(seen.widths)], tops: [...new Set(seen.tops)] }));
check('after a save and a rebuild every note is there and level with its line', g.length === 6 && Math.abs(g[0].top - g[0].line) <= 3 && Math.abs(g.find((n) => n.body === 'amended ').top - g.find((n) => n.body === 'amended ').line) <= 3 && Math.abs(g[5].top - g[5].line) <= 3, JSON.stringify(g.map((n) => [n.body, n.top - n.line])));

// The mark of the cursor's line: at once after a pause
await new Promise((r) => setTimeout(r, 500));
// Judged by when the page asks, not by when the answer is drawn: the first depends on txted, the second on the machine.
const mark = await page.evaluate(async () => {
  const { view } = window.txted;
  const state = () => { const m = document.querySelector('.pdf-mark'); return m ? `${m.parentElement.dataset.page}:${m.style.top}` : ''; };
  const before = state();
  const at = view.state.doc.toString().indexOf('Paragraph 3 ');
  const t = performance.now();
  view.dispatch({ selection: { anchor: at } });
  await new Promise((resolve) => { const tick = () => (state() !== before || performance.now() - t > 5000 ? resolve() : requestAnimationFrame(tick)); tick(); });
  const asked = performance.getEntriesByType('resource').filter((entry) => entry.name.includes('/api/latex/to-pdf') && entry.startTime >= t - 1).map((entry) => entry.startTime - t);
  return { moved: state() !== before, askedMs: Math.round(Math.min(...asked)), drawnMs: Math.round(performance.now() - t) };
});
check('a cursor move after a pause is looked up in the PDF at once, and its line is marked', mark.moved && mark.askedMs < 60, JSON.stringify(mark));
console.log(`      asked ${mark.askedMs} ms after the cursor moved, mark drawn after ${mark.drawnMs} ms`);

// A note of another file
await page.locator('.pdf-note.elsewhere', { hasText: 'check the factor' }).click();
await opened('one.tex');
await page.waitForSelector('.popup textarea', { timeout: 6000 }).catch(() => {});
check('a click on a note of another file opens that file with the comment box on that comment', (await page.locator('.popup textarea').count()) === 1 && (await page.inputValue('.popup textarea').catch(() => '')) === 'check the factor');
await page.locator('.popup button', { hasText: 'Remove comment' }).click();
await waitNotes(5);
check('and it can be removed there in one more click', !(await docText()).includes('\\cmt{') && (await docText()).includes('Deep formula here.') && !(await notes()).includes('check the factor'), (await notes()).join('|'));

const unexpected = errors.filter((e) => !/Failed to load resource|access control checks/.test(e));
check('no unexpected console or page errors', unexpected.length === 0, unexpected.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
