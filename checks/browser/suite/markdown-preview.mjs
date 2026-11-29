// The Markdown preview: rendering, math, comments, jumps between source and preview, speed.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted } from '../lib.mjs';

const dir = path.join(S, 'docs', 'preview-' + Date.now());
fs.mkdirSync(dir);
const md = path.join(dir, 'paper.md');
const filler = Array.from({ length: 30 }, (_, i) => `Filler paragraph number ${i} with some words to make the document long.`).join('\n\n');
const SOURCE = [
  '<!-- sec:intro -->', '# Estimation', '',
  'The estimator is {{ asymptotically unbiased [[needs a proof]] }} under the null, with rate $\\frac{a}{\\sqrt{b}}$ overall.', '',
  'The quick brown fox jumps over the lazy dog, and the second fox sleeps.', '',
  '- alpha item', '- beta item', '- gamma item', '',
  '$$', '\\mathcal{L}(\\theta) = \\sum_{i=1}^n \\lambda_i^2', '$$', '',
  filler, '',
  'Final paragraph about the zebra crossing.', '',
  'Unsafe <img src=x onerror="window.pwned=1"> and <script>window.pwned=2</script> text.', '',
].join('\n');
fs.writeFileSync(md, SOURCE);

let { browser, page, errors, docText } = await openEditor(md);
const button = (label) => page.locator(`#toolbar-buttons button:text-is("${label}")`);
const blocks = () => page.locator('#preview .pv-block').count();
const head = () => page.evaluate(() => window.txted.view.state.selection.main.head);
const around = async () => { const h = await head(); const d = await docText(); return d.slice(Math.max(0, h - 12), h + 12); };
const visible = (selector) => page.evaluate((sel) => { const e = document.querySelector(sel); return !!e && getComputedStyle(e).display !== 'none'; }, selector);
// Screen point at the middle of the first occurrence of `word` in the preview.
const pointOf = (word, nth = 0) => page.evaluate(([w, n]) => {
  const walker = document.createTreeWalker(document.getElementById('preview'), NodeFilter.SHOW_TEXT);
  let seen = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    let index = node.data.indexOf(w);
    while (index !== -1) {
      if (seen++ === n) {
        node.parentElement.scrollIntoView({ block: 'center' }); // the pane may be scrolled elsewhere
        const range = document.createRange(); range.setStart(node, index + 1); range.setEnd(node, index + w.length - 1);
        const r = range.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
      index = node.data.indexOf(w, index + 1);
    }
  }
  throw new Error('not in preview: ' + w);
}, [word, nth]);
const clickWord = async (word, nth) => { const p = await pointOf(word, nth); await page.mouse.click(p.x, p.y); };
const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));

check('starts with the source only, and renders nothing while the preview is hidden', (await visible('#editor')) && !(await visible('#preview')) && (await blocks()) === 0 && (await button('Source').getAttribute('class')).includes('active'));

await button('Split').click();
check('Split shows both panes', (await visible('#editor')) && (await visible('#preview')) && (await blocks()) > 30);
const text = await page.textContent('#preview');
check('Markdown is rendered: heading, list, no label comment', (await page.locator('#preview h1').textContent()) === 'Estimation' && (await page.locator('#preview li').count()) === 3 && !text.includes('sec:intro'));
check('math is typeset by KaTeX, inline and display', (await page.locator('#preview .katex').count()) === 2 && (await page.locator('#preview .katex-display').count()) === 1);
const noteStyle = await page.locator('#preview .pv-cmt').evaluate((e) => getComputedStyle(e).backgroundColor);
check('the comment shows as highlighted text with its note, delimiters gone', (await page.locator('#preview .pv-cmt').textContent()) === 'asymptotically unbiased' && (await page.locator('#preview .pv-note').textContent()) === 'needs a proof' && !text.includes('{{') && noteStyle !== 'rgba(0, 0, 0, 0)', noteStyle);
// The unsafe paragraph is at the end: far blocks are placeholders until scrolled to.
await page.evaluate(() => { const pane = document.getElementById('preview'); pane.scrollTop = pane.scrollHeight; });
await page.waitForFunction(() => document.getElementById('preview').textContent.includes('window.pwned=2'), null, { timeout: 3000 });
const unsafe = await page.textContent('#preview');
check('HTML in the document is shown as text and never runs', (await page.evaluate(() => window.pwned)) === undefined && unsafe.includes('<script>window.pwned=2</script>') && unsafe.includes('<img src=x onerror="window.pwned=1">') && (await page.locator('#preview img, #preview script').count()) === 0);
await page.evaluate(() => { document.getElementById('preview').scrollTop = 0; });
await page.waitForFunction(() => document.querySelectorAll('#preview .katex').length === 2, null, { timeout: 3000 });
await page.screenshot({ path: path.join(S, 'preview-split.png') });

// Rendered -> source
await clickWord('lazy');
check('clicking a word in the preview puts the cursor in that word in the source', (await around()).includes('the lazy dog') && await page.evaluate(() => window.txted.view.hasFocus), await around());
await clickWord('fox', 1);
check('of two identical words, the one clicked is the one reached', (await around()).includes('second fox sleeps'), await around());
await clickWord('gamma');
check('clicking a list item reaches its own line', (await around()).includes('- gamma item'), await around());
const formula = await page.locator('#preview .katex-display').boundingBox();
await page.mouse.click(formula.x + formula.width / 2, formula.y + formula.height / 2);
check('clicking a formula reaches its TeX', (await around()).includes('\\mathcal{L}'), await around());
check('the clicked block is marked', (await page.locator('#preview .pv-here').count()) === 1 && (await page.locator('#preview .pv-here .katex-display').count()) === 1);

// Source -> rendered
await page.evaluate(() => { const { view } = window.txted; const i = view.state.doc.toString().indexOf('zebra'); view.dispatch({ selection: { anchor: i }, scrollIntoView: true }); });
await settle(100);
const here = await page.evaluate(() => { const e = document.querySelector('#preview .pv-here'); const r = e.getBoundingClientRect(); const p = document.getElementById('preview').getBoundingClientRect(); return { text: e.textContent, inView: r.top >= p.top && r.bottom <= p.bottom }; });
check('moving the cursor in the source marks the matching block and scrolls it into view', here.text.includes('zebra') && here.inView, JSON.stringify(here));

// Incremental redraw
await page.evaluate(() => { document.querySelector('#preview .pv-block').keptNode = true; document.querySelector('#preview .pv-block:last-child').keptNode = true; });
await page.evaluate(() => { const { view } = window.txted; const i = view.state.doc.toString().indexOf('zebra'); view.dispatch({ changes: { from: i, insert: 'striped ' } }); });
await page.waitForFunction(() => document.getElementById('preview').textContent.includes('striped zebra'), null, { timeout: 2000 });
const kept = await page.evaluate(() => [document.querySelector('#preview .pv-block').keptNode === true, document.querySelector('#preview .pv-block:last-child').keptNode === true, [...document.querySelectorAll('#preview .pv-block')].filter((b) => b.textContent.includes('striped')).length]);
check('typing redraws the edited block and leaves the others in place', kept[0] && kept[1] && kept[2] === 1, JSON.stringify(kept));

// Comment from the preview
await page.locator('#preview .pv-note').click();
check('clicking a note in the preview opens that comment', (await page.locator('.popup').count()) === 1 && (await page.inputValue('.popup textarea')) === 'needs a proof');
await page.keyboard.type('cite a source');
await page.keyboard.press('Enter');
await page.waitForFunction(() => document.querySelector('#preview .pv-note')?.textContent === 'cite a source', null, { timeout: 2000 });
check('editing it updates the file text and the preview', (await docText()).includes('{{ asymptotically unbiased [[cite a source]] }}'));

// Selecting text in the preview is not a jump
const before = await head();
const a = await pointOf('quick'); const b = await pointOf('lazy');
await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up();
const selected = await page.evaluate(() => window.getSelection().toString());
check('dragging selects text in the preview without moving the cursor', selected.includes('brown fox') && (await head()) === before, selected);
await page.evaluate(() => window.getSelection().removeAllRanges());

// Preview-only layout
await button('Preview').click();
check('Preview hides the source', !(await visible('#editor')) && (await visible('#preview')));
await page.screenshot({ path: path.join(S, 'preview-only.png') });
await clickWord('beta');
await settle(100);
check('a click in preview-only layout stays there and keeps the place as the cursor', !(await visible('#editor')) && (await around()).includes('- beta item') && (await button('Preview').getAttribute('class')).includes('active'), await around());

// Persistence
await button('Preview').click();
await page.reload();
await page.waitForSelector('#preview .pv-block');
check('the layout is remembered across a reload', !(await visible('#editor')) && (await button('Preview').getAttribute('class')).includes('active'));
await button('Source').click();
check('Source hides the preview again', (await visible('#editor')) && !(await visible('#preview')));
check('no console or page errors (markdown)', errors.length === 0, errors.join(' | '));
await browser.close();

// LaTeX: the same layout buttons (the PDF preview has its own script, tex.mjs).
const tex = path.join(dir, 'paper.tex');
fs.writeFileSync(tex, 'A \\cmt{b}{c} d.\n');
({ browser, page, errors } = await openEditor(tex));
const labels = await page.locator('#toolbar-buttons button').allTextContents();
check('a LaTeX file has the layout buttons and opens on the source', labels.includes('Split') && labels.includes('Markup') && await page.evaluate(() => getComputedStyle(document.getElementById('editor')).display !== 'none'), labels.join(','));
check('no console or page errors (latex)', errors.length === 0, errors.join(' | '));
await browser.close();

// Speed on a long, math-heavy document.
const big = path.join(dir, 'big.md');
const f = ['\\frac{a}{\\sqrt{b}}', 'x_{t+1} = A x_t', '\\sum_{i=1}^n \\lambda_i^2'];
let doc = '';
for (let i = 0; i < 400; i++) doc += `## Section ${i}\n\nThe estimator $${f[i % 3]}$ is {{ asymptotically unbiased [[needs a proof]] }} under the null, and $${f[(i + 1) % 3]}$ holds for all $n \\geq ${i}$.\n\n$$\n\\mathcal{L}_{${i}} = ${f[(i + 2) % 3]}\n$$\n\n- item one\n- item two\n\n`;
fs.writeFileSync(big, doc);
({ browser, page, errors } = await openEditor(big));
await page.evaluate(() => localStorage.setItem('txted.layout', 'source'));
await page.reload();
await page.waitForSelector('.cm-content');
const timing = await page.evaluate(async () => {
  const split = [...document.querySelectorAll('#toolbar-buttons button')].find((b) => b.textContent === 'Split');
  let t = performance.now(); split.click(); const first = performance.now() - t;
  const { view } = window.txted; const middle = view.state.doc.toString().indexOf('Section 200');
  const typing = []; const redraw = [];
  for (let i = 0; i < 12; i++) {
    const changed = new Promise((resolve) => { const o = new MutationObserver(() => { o.disconnect(); resolve(performance.now()); }); o.observe(document.getElementById('preview'), { childList: true, subtree: true }); });
    t = performance.now();
    view.dispatch({ changes: { from: middle + 11 + i, insert: 'x' } });
    typing.push(performance.now() - t);
    redraw.push((await changed) - t);
  }
  const median = (a) => a.sort((x, y) => x - y)[a.length >> 1];
  return { kB: Math.round(view.state.doc.length / 1024), blocks: document.querySelectorAll('#preview .pv-block').length, formulas: document.querySelectorAll('#preview .katex').length, firstRenderMs: Math.round(first), keystrokeMs: +median(typing).toFixed(1), keystrokeToPreviewMs: Math.round(median(redraw)) };
});
console.log('speed:', JSON.stringify(timing));
// Loose limits on purpose: this guards against a collapse (seconds), on any machine. The exact numbers are measure.mjs.
check('long document: typing stays instant and the preview follows within half a second', timing.keystrokeMs < 30 && timing.keystrokeToPreviewMs < 500 && timing.blocks === 2000, JSON.stringify(timing));
check('no console or page errors (long document)', errors.length === 0, errors.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
