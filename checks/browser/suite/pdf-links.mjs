// The links inside the built PDF, and the Back button. Needs TeX.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted } from '../lib.mjs';

const proj = path.join(S, 'docs', 'links-' + Date.now());
fs.mkdirSync(proj, { recursive: true });
const main = path.join(proj, 'main.tex');
const body = (n) => Array.from({ length: 12 }, (_, i) => `Paragraph ${i} of section ${n}, with enough words to make a line of text.\n`).join('\n');
fs.writeFileSync(main, `\\documentclass{article}\n\\usepackage[colorlinks=true]{hyperref}\n\\begin{document}\n\\tableofcontents\n\\clearpage\n\\section{First}\\label{s1}\n${body(1)}\nSee Section~\\ref{s3} and \\url{https://example.org/paper}.\n\\clearpage\n\\section{Second}\n${body(2)}\n\\clearpage\n\\section{Third}\\label{s3}\n${body(3)}\n\\clearpage\n\\section{Fourth}\n${body(4)}\n\\end{document}\n`);

const { browser, page, errors } = await openEditor(main);
await page.context().route('**example.org**', (route) => route.abort());
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('txted.layout', 'split'); });
await page.reload();
await page.waitForSelector('.pdf-page[data-page="1"] .pdf-link', { timeout: 40000 });
const cursorLine = () => page.evaluate(() => { const { view } = window.txted; return view.state.doc.lineAt(view.state.selection.main.head).number; });
const scrollTop = () => page.evaluate(() => Math.round(document.getElementById('preview').scrollTop));
// Which page is at the top edge of the pane, and how far down that page the edge is (0..1).
const atTop = () => page.evaluate(() => { const pane = document.getElementById('preview').getBoundingClientRect(); for (const el of document.querySelectorAll('.pdf-page')) { const b = el.getBoundingClientRect(); if (b.top <= pane.top + 1 && b.bottom > pane.top + 1) return [Number(el.dataset.page), +((pane.top - b.top) / b.height).toFixed(2)]; } return null; });
const frames = (n = 6) => page.evaluate((count) => new Promise((resolve) => { let i = 0; const step = () => (++i >= count ? resolve() : requestAnimationFrame(step)); requestAnimationFrame(step); }), n);

await page.evaluate(() => { const { view } = window.txted; view.focus(); view.dispatch({ selection: { anchor: 0 } }); });
await new Promise((r) => setTimeout(r, 500));
await page.evaluate(() => { document.getElementById('preview').scrollTop = 0; });
await frames();
const tocLinks = await page.locator('.pdf-page[data-page="1"] .pdf-link').count();
check('the table of contents has one link per entry', tocLinks === 4, String(tocLinks));
check('no Back button before a link is followed', await page.locator('.pdf-back').isHidden());
const lineBefore = await cursorLine();
await page.locator('.pdf-page[data-page="1"] .pdf-link').nth(2).click();
await frames();
const [topPage, share] = (await atTop()) ?? [];
check('a click on a table-of-contents entry goes to that section in the PDF', topPage === 4 && share > 0.02 && share < 0.3, JSON.stringify([topPage, share]));
check('and leaves the cursor in the source where it was', (await cursorLine()) === lineBefore && (await page.evaluate(() => window.txted.view.hasFocus)), `${lineBefore} -> ${await cursorLine()}`);
await page.waitForSelector('.pdf-page[data-page="4"] canvas');
await page.screenshot({ path: path.join(S, 'tex-links.png') });
check('a Back button appears', await page.locator('.pdf-back').isVisible());
await page.locator('.pdf-back').click();
await frames();
check('Back returns to where the reader was, and goes away', (await scrollTop()) === 0 && (await page.locator('.pdf-back').isHidden()), String(await scrollTop()));

// A \ref and a web address, on page 2
await page.evaluate(() => document.querySelector('.pdf-page[data-page="2"]').scrollIntoView({ block: 'start' }));
await page.waitForSelector('.pdf-page[data-page="2"] .pdf-link');
await frames();
const titles = await page.locator('.pdf-page[data-page="2"] .pdf-link').evaluateAll((l) => l.map((a) => a.title));
check('a page lists its reference and its web address as links', titles.length === 2 && titles.includes('https://example.org/paper'), titles.join(' | '));
await page.locator('.pdf-page[data-page="2"] .pdf-link[title="Go to this place in the PDF"]').click();
await frames();
check('a \\ref goes to the section it names', ((await atTop()) ?? [])[0] === 4, JSON.stringify(await atTop()));
await page.locator('.pdf-back').click();
await frames();
const [popup] = await Promise.all([page.context().waitForEvent('page', { timeout: 5000 }), page.locator('.pdf-page[data-page="2"] .pdf-link[title^="https://"]').click()]);
check('a web address opens in a new tab, and this one stays', popup.url().includes('example.org/paper') || (await popup.evaluate(() => location.href).catch(() => '')).includes('example.org') || popup.url() === 'about:blank' || popup.url().startsWith('chrome-error'), popup.url());
await popup.close();
check('this tab still shows the document', (await page.title()).replace('* ', '').startsWith('main.tex'));

// Zoom keeps the links in place
await page.locator('.pdf-zoom button', { hasText: '+' }).click();
await new Promise((r) => setTimeout(r, 600));
await page.evaluate(() => { document.getElementById('preview').scrollTop = 0; });
await page.waitForSelector('.pdf-page[data-page="1"] .pdf-link');
await page.locator('.pdf-page[data-page="1"] .pdf-link').nth(0).click();
await frames();
check('links still lead to the right place after zooming', ((await atTop()) ?? [])[0] === 2, JSON.stringify(await atTop()));
await page.locator('.pdf-zoom button').nth(1).click();

const unexpected = errors.filter((e) => !/Failed to load resource|access control checks|example\.org/.test(e));
check('no unexpected console or page errors', unexpected.length === 0, unexpected.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
