// Measures how the page responds on long Markdown documents: the cost of a
// keystroke with the preview open, how soon the preview follows, and how
// smoothly the preview scrolls. Prints numbers, judges nothing: run it before
// and after a change that could cost time, in the engine the change is for.
//   TXTED_ENGINE=webkit node measure.mjs
// What to expect (2026-11, WebKit 18.5): keystroke about 4 ms, preview after
// about 75 ms, a frame every 17 ms, text off its place by 2 px at most.

import fs from 'node:fs';
import path from 'node:path';
import { S, ENGINE, openEditor } from './lib.mjs';
import { generate } from './gen.mjs';

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const startInSplit = async (file) => {
  const opened = await openEditor(file);
  await opened.page.evaluate(() => { localStorage.setItem('txted.layout', 'split'); localStorage.setItem('txted.panel', ''); localStorage.setItem('txted.sidebar', ''); });
  await opened.page.reload();
  await opened.page.waitForSelector('#preview .pv-block');
  await opened.page.waitForTimeout(500);
  return opened;
};

// Typing: a 95 kB document with formulas, comments and lists in every section.
const formulas = ['\\frac{a}{\\sqrt{b}}', 'x_{t+1} = A x_t', '\\sum_{i=1}^n \\lambda_i^2'];
let text = '';
for (let i = 0; i < 400; i++) text += `## Section ${i}\n\nThe estimator $${formulas[i % 3]}$ is {{ asymptotically unbiased [[needs a proof]] }} under the null, and $${formulas[(i + 1) % 3]}$ holds for all $n \\geq ${i}$.\n\n$$\n\\mathcal{L}_{${i}} = ${formulas[(i + 2) % 3]}\n$$\n\n- item one\n- item two\n\n`;
const typingFile = path.join(S, 'docs', 'typing.md');
fs.writeFileSync(typingFile, text);
let { browser, page } = await startInSplit(typingFile);
const typing = await page.evaluate(async () => {
  const { view } = window.txted;
  const middle = view.state.doc.toString().indexOf('Section 200');
  view.dispatch({ selection: { anchor: middle }, scrollIntoView: true });
  await new Promise((resolve) => setTimeout(resolve, 500));
  const keystroke = [];
  const follow = [];
  for (let i = 0; i < 12; i++) {
    const redrawn = new Promise((resolve) => {
      const observer = new MutationObserver(() => { observer.disconnect(); resolve(performance.now()); });
      observer.observe(document.getElementById('preview'), { childList: true, subtree: true });
    });
    const start = performance.now();
    view.dispatch({ changes: { from: middle + 11 + i, insert: 'x' }, selection: { anchor: middle + 12 + i } });
    keystroke.push(performance.now() - start);
    follow.push((await redrawn) - start);
    await new Promise((resolve) => setTimeout(resolve, 300)); // a typist's pause: each keystroke is measured alone
  }
  return { kB: Math.round(view.state.doc.length / 1024), keystroke, follow };
});
await browser.close();

// Scrolling: a 1 MB document, through blocks that were never drawn before.
const scrollFile = path.join(S, 'docs', 'scrolling.md');
fs.writeFileSync(scrollFile, generate(1000 * 1024, 'math'));
({ browser, page } = await startInSplit(scrollFile));
const scrolling = await page.evaluate(async () => {
  const pane = document.getElementById('preview');
  const box = pane.getBoundingClientRect();
  const run = async (step, count) => {
    const frames = [];
    const jumps = [];
    let last = performance.now();
    for (let i = 0; i < count; i++) {
      // A block that is on screen should move by exactly the scrolled distance.
      const eye = document.elementFromPoint(box.left + box.width / 2, box.top + (step > 0 ? box.height - 60 : 60))?.closest('.pv-block');
      const before = eye?.getBoundingClientRect().top;
      pane.scrollTop += step;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const now = performance.now();
      frames.push((now - last) / 2);
      last = now;
      if (eye?.isConnected) jumps.push(Math.abs(eye.getBoundingClientRect().top - before + step));
    }
    return { frames, jumps };
  };
  pane.scrollTop = pane.scrollHeight * 0.5;
  await new Promise((resolve) => setTimeout(resolve, 600));
  const up = await run(-250, 80);
  pane.scrollTop = pane.scrollHeight * 0.7;
  await new Promise((resolve) => setTimeout(resolve, 600));
  const down = await run(250, 80);
  return { up, down };
});
await browser.close();

const ms = (value) => `${value.toFixed(value < 10 ? 1 : 0)} ms`;
const worst = (list) => Math.max(...list);
console.log(`engine: ${ENGINE}`);
console.log(`typing in a ${typing.kB} kB document, preview open`);
console.log(`  one keystroke              median ${ms(median(typing.keystroke))}, worst ${ms(worst(typing.keystroke))}`);
console.log(`  preview shows it after     median ${ms(median(typing.follow))}`);
console.log('scrolling the preview of a 1 MB document, 250 px per frame');
for (const [name, { frames, jumps }] of Object.entries(scrolling)) {
  console.log(`  ${name.padEnd(5)} one frame            median ${ms(median(frames))}, worst ${ms(worst(frames))}`);
  console.log(`  ${name.padEnd(5)} text off its place   median ${median(jumps).toFixed(0)} px, worst ${worst(jumps).toFixed(0)} px`);
}
