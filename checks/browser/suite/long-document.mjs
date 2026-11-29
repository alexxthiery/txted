// A 1 MB Markdown document: only the blocks near the visible part are drawn, and everything still works.
import path from 'node:path';
import fs from 'node:fs';
import { S, openEditor, check, failed, txted } from '../lib.mjs';
import { generate } from '../gen.mjs';

const file = path.join(S, 'docs', 'math-1000.md');
fs.writeFileSync(file, generate(1000 * 1024, 'math'));
const { browser, page, errors, docText } = await openEditor(file);
await page.evaluate(() => localStorage.setItem('txted.layout', 'split'));
await page.reload();
await page.waitForSelector('#preview .pv-block');
const frames = (n = 3) => page.evaluate((count) => new Promise((resolve) => { let i = 0; const step = () => (++i >= count ? resolve() : requestAnimationFrame(step)); requestAnimationFrame(step); }), n);
const stats = () => page.evaluate(() => {
  const pane = document.getElementById('preview');
  const all = [...pane.children];
  const drawn = all.filter((b) => b.childElementCount > 0);
  return { blocks: all.length, drawn: drawn.length, nodes: pane.querySelectorAll('*').length, firstDrawn: all.indexOf(drawn[0]), lastDrawn: all.indexOf(drawn.at(-1)), scrollHeight: pane.scrollHeight };
});
await frames();

const start = await stats();
check('only blocks near the top are drawn at first', start.blocks > 2000 && start.drawn > 5 && start.drawn < 200 && start.firstDrawn === 0, JSON.stringify(start));

// Scroll through the document in big steps: blocks appear ahead, far ones are emptied.
await page.evaluate(async () => { const pane = document.getElementById('preview'); for (let i = 0; i < 40; i++) { pane.scrollTop += 4000; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); } });
await frames();
const middle = await stats();
const visibleText = await page.evaluate(() => { const pane = document.getElementById('preview'); const box = pane.getBoundingClientRect(); const e = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return e ? e.closest('.pv-block')?.textContent.length ?? 0 : 0; });
check('after scrolling far, what is on screen is drawn and the start has been emptied', visibleText > 0 && middle.firstDrawn > 50 && middle.drawn < 300 && middle.nodes < 40000, JSON.stringify({ ...middle, visibleText }));

// Scrolling back to the same place shows the same content at the same position (heights are remembered).
const probe = () => page.evaluate(() => { const pane = document.getElementById('preview'); const box = pane.getBoundingClientRect(); const block = document.elementFromPoint(box.left + box.width / 2, box.top + 40)?.closest('.pv-block'); return { top: pane.scrollTop, index: [...pane.children].indexOf(block), offset: block ? Math.round(block.getBoundingClientRect().top - box.top) : null }; });
const there = await probe();
await page.evaluate(async () => { const pane = document.getElementById('preview'); const back = pane.scrollTop; pane.scrollTop = 0; await new Promise((r) => setTimeout(r, 200)); pane.scrollTop = back; await new Promise((r) => setTimeout(r, 200)); });
// The same block is measured again: a probe at a fixed height may sit on the edge between two blocks.
const again = await page.evaluate((index) => { const pane = document.getElementById('preview'); return { top: pane.scrollTop, index, offset: Math.round(pane.children[index].getBoundingClientRect().top - pane.getBoundingClientRect().top) }; }, there.index);
// Within a third of a line: emptied blocks keep their height in whole pixels, so a few pixels can add up, more or less with the fonts of the system.
check('returning to a scroll position shows the same block in the same place', Math.abs(again.offset - there.offset) <= 8, JSON.stringify([there, again]));

// Cursor far away in the source: the preview draws that block and scrolls to it.
const target = await page.evaluate(() => { const { view } = window.txted; const doc = view.state.doc.toString(); const pos = doc.indexOf('Section', Math.floor(doc.length * 0.9)); view.dispatch({ selection: { anchor: pos + 3 }, scrollIntoView: true }); return doc.slice(pos, pos + 30).split('\n')[0]; });
await frames();
const here = await page.evaluate(() => { const e = document.querySelector('#preview .pv-here'); const r = e.getBoundingClientRect(); const p = document.getElementById('preview').getBoundingClientRect(); return { text: e.textContent.trim(), inView: r.top >= p.top && r.bottom <= p.bottom }; });
check('a far cursor position is drawn, marked and scrolled into view', target.includes(here.text.slice(0, 12)) && here.inView, JSON.stringify({ target, here }));

// Click a word there: jump back into the source.
const point = await page.evaluate(() => { const block = document.querySelector('#preview .pv-here').nextElementSibling; block.scrollIntoView({ block: 'center' }); const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT); let node = walker.nextNode(); while (node && node.data.trim().length < 12) node = walker.nextNode(); const range = document.createRange(); range.setStart(node, 2); range.setEnd(node, 8); const r = range.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, text: node.data.slice(0, 10) }; });
await frames();
const fresh = await page.evaluate((pt) => { const e = document.elementFromPoint(pt.x, pt.y); return e?.closest('.pv-block')?.textContent.length ?? 0; }, point);
await page.mouse.click(point.x, point.y);
const jumped = await page.evaluate(() => { const { view } = window.txted; const h = view.state.selection.main.head; return { ratio: h / view.state.doc.length, focus: view.hasFocus }; });
check('clicking in a far part of the preview jumps to that part of the source', fresh > 0 && jumped.ratio > 0.85 && jumped.focus, JSON.stringify({ point, jumped }));

// Editing the block on screen: its new version is there at once, never an empty frame.
const edit = await page.evaluate(async () => {
  const { view } = window.txted; const head = view.state.selection.main.head; const pane = document.getElementById('preview');
  const emptySeen = []; let done;
  const finished = new Promise((r) => { done = r; });
  const observer = new MutationObserver(() => { emptySeen.push(document.querySelector('#preview .pv-here')?.childElementCount ?? -1); if (pane.textContent.includes('ZZEDITZZ')) { observer.disconnect(); done(); } });
  observer.observe(pane, { childList: true, subtree: true });
  view.dispatch({ changes: { from: head, insert: 'ZZEDITZZ' } });
  await finished;
  const edited = [...pane.children].filter((b) => b.textContent.includes('ZZEDITZZ'));
  return { blocksWithEdit: edited.length, drawnAtOnce: edited[0]?.childElementCount > 0, emptySeen };
});
check('typing in a visible block redraws it immediately', edit.blocksWithEdit === 1 && edit.drawnAtOnce, JSON.stringify(edit));
const end = await stats();
check('the page stays small after all of this', end.nodes < 40000 && end.blocks === start.blocks, JSON.stringify(end));
check('the document text is intact apart from the edit', (await docText()).includes('ZZEDITZZ') && (await docText()).length === (await page.evaluate(() => window.txted.view.state.doc.length)));
check('no console or page errors', errors.length === 0, errors.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
