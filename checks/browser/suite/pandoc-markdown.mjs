// A paper written for Pandoc: its header of settings, TeX environments, boxes, attributes
// and citations are drawn in the preview as what they are, not as stretches of source.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed } from '../lib.mjs';

const filler = Array.from({ length: 40 }, (_, i) => `Filler paragraph number ${i} with some words to make the document long.`).join('\n\n');
const SOURCE = [
  '---',
  'title: "What can twin studies tell us?"',
  'subtitle: "Heritability and its limits"',
  'date: |',
  '  | A critical introduction,',
  '  | December 2026',
  'fontsize: 11pt',
  'header-includes:',
  '  - \\usepackage{amsmath}',
  '---',
  '',
  '## Introduction: an idea {.unnumbered}',
  '',
  'Lewontin makes the distinction clearly [[1](#ref-1)], on pages 400--411.',
  '',
  'In a simple model, write an outcome as',
  '\\begin{align*}',
  'Y&=\\mu+G_*+W,',
  '\\end{align*}',
  'where $G_*$ is inherited.',
  '',
  '::: {.definition #def:h title="Heritability"}',
  'Write $V_A$ for the additive variance.',
  '\\begin{equation*}',
  'h^2=\\frac{V_A}{V_Y}',
  '\\end{equation*}',
  ':::',
  '',
  '**Table 1.** Covariances.',
  '',
  '| Component | MZ covariance |',
  '| --------- | ------------: |',
  '| Additive  | $V_A$         |',
  '',
  filler,
  '',
  '\\appendix',
  '',
  '## References {#refs}',
  '',
  '1. []{#ref-1} Lewontin, R. C. (1974). **The analysis of variance.**',
  '2. []{#ref-2} Visscher, P. M. (2008). **Heritability in the genomics era.**',
  '',
].join('\n');
const file = path.join(S, 'docs', 'twins.md');
fs.writeFileSync(file, SOURCE);

const { browser, page, errors } = await openEditor(file);
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('txted.layout', 'split'); });
await page.reload();
await page.waitForSelector('#preview .pv-title');
const preview = () => page.locator('#preview').innerText();
const lineOfCursor = () => page.evaluate(() => { const { state } = window.txted.view; return state.doc.lineAt(state.selection.main.head).text; });
const inView = (selector) => page.evaluate((sel) => {
  const pane = document.getElementById('preview').getBoundingClientRect();
  return [...document.querySelectorAll(sel)].some((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.top >= pane.top && r.bottom <= pane.bottom; });
}, selector);

const title = await page.locator('#preview .pv-title').innerText();
check('the header of settings is a title block: title, subtitle, date', /^What can twin studies tell us\?\s+Heritability and its limits\s+A critical introduction,\s+December 2026$/.test(title.trim()), title);
check('its other settings are not shown', !/fontsize|usepackage|header-includes|^---/m.test(await preview()), (await preview()).slice(0, 200));
check('TeX environments written without $$ are typeset', (await page.locator('#preview .katex-display').count()) === 2 && (await page.locator('#preview .katex-error').count()) === 0 && !/\\begin|\\end/.test((await preview()).replace(/\\begin\{align\*\}[\s\S]*?\\end\{align\*\}/g, '')));
const box = page.locator('#preview .pv-box');
const boxStyle = await box.evaluate((e) => getComputedStyle(e).backgroundColor);
check('a fenced div is a box with its title, set apart by its background', (await box.locator('.pv-box-title').innerText()) === 'Definition (Heritability)' && (await box.locator('.katex-display').count()) === 1 && !(await preview()).includes(':::') && boxStyle !== 'rgba(0, 0, 0, 0)', boxStyle);
await page.locator('#toolbar button:text-is("Outline")').click();
const outline = JSON.stringify(await page.locator('#sidebar .side-item').allTextContents());
check('the attributes of a heading are not shown, in the preview or in the outline', (await page.locator('#preview h2').first().innerText()) === 'Introduction: an idea'
  && outline === JSON.stringify(['Introduction: an idea', 'References']), outline);
const gaps = await page.locator('#preview table').evaluate((table) => {
  const inner = table.getBoundingClientRect();
  const block = table.closest('.pv-block');
  const outer = block.getBoundingClientRect();
  const style = getComputedStyle(block);
  return { left: inner.left - outer.left - parseFloat(style.borderLeftWidth) - parseFloat(style.paddingLeft), right: outer.right - inner.right };
});
check('a table narrower than the text sits in the middle of the column, as on the page of a paper', gaps.left > 20 && Math.abs(gaps.left - gaps.right) < 2, JSON.stringify(gaps));
const middles = await page.evaluate(() => {
  const middle = (element) => { const range = document.createRange(); range.selectNodeContents(element); const box = range.getBoundingClientRect(); return box.left + box.width / 2; };
  return { caption: middle(document.querySelector('#preview .pv-caption')), table: middle(document.querySelector('#preview table')) };
});
check('the caption written above a table is centred with it', Math.abs(middles.caption - middles.table) < 2, JSON.stringify(middles));
check('two hyphens between page numbers are a dash', (await preview()).includes('400\u2013411'));

// A click on the title block leads to the title in the source.
await page.locator('#preview .pv-title h1').click();
check('a click on the title leads to its line in the header', (await lineOfCursor()).startsWith('title:'), await lineOfCursor());

// A citation leads to its reference, far below.
check('before the citation is followed, the references are out of sight', !(await inView('#preview ol li')));
await page.locator('#preview a[href="#ref-1"]').click();
await page.waitForFunction(() => document.querySelector('#preview .pv-here')?.textContent.includes('Lewontin, R. C.'), null, { timeout: 3000 });
check('a click on a citation puts the cursor on the reference in the source, and shows it in the preview',
  (await lineOfCursor()).startsWith('1. []{#ref-1}') && (await inView('#preview .pv-here')), await lineOfCursor());
const reference = await page.locator('#preview .pv-here').innerText();
check('the reference shows no span markup, and the line of TeX above the heading is not drawn', reference.trim().startsWith('Lewontin') && !(await preview()).includes('\\appendix'), reference);

// The same in Preview, where a click stays in the preview.
await page.locator('#toolbar-buttons button:text-is("Preview")').click();
await page.evaluate(() => { document.getElementById('preview').scrollTop = 0; });
await page.waitForFunction(() => document.querySelector('#preview a[href="#ref-1"]'));
await page.locator('#preview a[href="#ref-1"]').click();
await page.waitForFunction(() => document.querySelector('#preview .pv-here')?.textContent.includes('Lewontin, R. C.'), null, { timeout: 3000 });
check('in Preview, the citation scrolls the preview to the reference', await inView('#preview .pv-here'));

check('no console or page errors', errors.length === 0, errors.join(' | '));
await browser.close();
process.exit(failed() ? 1 : 0);
