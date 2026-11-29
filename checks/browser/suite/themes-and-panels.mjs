// Light and dark theme with readable contrast, resizable panels, sort order of the file tree.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, MOD } from '../lib.mjs';

const proj = path.join(S, 'docs', 'look-' + Date.now());
fs.mkdirSync(path.join(proj, 'sections'), { recursive: true });
const file = path.join(proj, 'paper.md');
fs.writeFileSync(file, '# Paper\n\nThe {{ main claim [[check this]] }} with $x^2$ and `code`.\n\n- item\n\n[link](http://x.org)\n');
const HOUR = 3600 * 1000;
const now = Date.now();
for (const [name, hoursAgo] of [['alpha.tex', 30], ['beta.md', 2], ['zeta.md', 0.1], ['refs.bib', 200]]) {
  fs.writeFileSync(path.join(proj, name), 'x');
  const t = new Date(now - hoursAgo * HOUR);
  fs.utimesSync(path.join(proj, name), t, t);
}
const old = new Date(now - 50 * HOUR);
fs.utimesSync(file, old, old);

const { browser, page, errors } = await openEditor(file);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('.cm-content');
const button = (label) => page.locator(`#toolbar button:text-is("${label}")`);
const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
const frames = (n = 4) => page.evaluate((count) => new Promise((resolve) => { let i = 0; const step = () => (++i >= count ? resolve() : requestAnimationFrame(step)); requestAnimationFrame(step); }), n);
const width = (selector) => page.evaluate((sel) => Math.round(document.querySelector(sel).getBoundingClientRect().width), selector);
// Contrast ratio (WCAG) between an element's text color and the first opaque background behind it.
const contrast = (selector) => page.evaluate((sel) => {
  const element = document.querySelector(sel);
  if (!element) return `missing ${sel}`;
  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (css) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = css; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data]; };
  let node = element; let bg = [0, 0, 0, 0];
  while (node && bg[3] < 250) { bg = rgba(getComputedStyle(node).backgroundColor); node = node.parentElement; }
  const fg = rgba(getComputedStyle(element).color);
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
  return +((a + 0.05) / (b + 0.05)).toFixed(1);
}, selector);
const drag = async (selector, toX) => { const box = await page.locator(selector).boundingBox(); await page.mouse.move(box.x + box.width / 2, box.y + 200); await page.mouse.down(); await page.mouse.move(toX, box.y + 210, { steps: 6 }); await page.mouse.up(); await frames(); };
const READABLE = ['.cm-line', '#file-name', '#toolbar button:not(.active)', '#toolbar button.active', '#preview .pv-block p', '#preview .pv-note', '.cm-cmt-chip', '#panel .panel-quote', '#sidebar .side-name', '.cm-gutterElement:last-child'];

// Theme
await button('Split').click();
await button('Comments').click();
await button('Files').click();
await page.waitForSelector('#sidebar .side-file');
check('the page starts in the light theme on a light system, with a small switch at the far right', (await theme()) === 'light' && (await page.evaluate(() => { const s = document.getElementById('theme-switch').getBoundingClientRect(); const t = document.getElementById('toolbar').getBoundingClientRect(); return s.width <= 18 && t.right - s.right < 30 && document.getElementById('toolbar').lastElementChild.id === 'theme-switch'; })));
const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
await page.screenshot({ path: path.join(S, 'look-light.png') });
await page.click('#theme-switch');
await frames();
const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
check('the switch turns the whole page dark', (await theme()) === 'dark' && lightBg === 'rgb(251, 250, 247)' && darkBg === 'rgb(28, 30, 34)', `${lightBg} -> ${darkBg}`);
const ratios = {};
await page.waitForTimeout(400); // colors fade over 0.12 s when the theme changes
for (const selector of READABLE) ratios[selector] = await contrast(selector);
const low = Object.entries(ratios).filter(([selector, ratio]) => !(ratio >= (selector.includes('gutter') ? 2 : 4.5)));
check('in the dark theme every kind of text is readable against its background', low.length === 0, JSON.stringify(ratios));
const whites = await page.evaluate(() => [...document.querySelectorAll('button, input, select, textarea, #panel .panel-item, #panel, #sidebar, #toolbar, .cm-editor, #preview')].filter((e) => getComputedStyle(e).backgroundColor === 'rgb(255, 255, 255)').map((e) => e.id || e.className || e.tagName));
check('nothing is left white in the dark theme', whites.length === 0, whites.join(','));
await page.evaluate(() => { const { view } = window.txted; const i = view.state.doc.toString().indexOf('with'); view.focus(); view.dispatch({ selection: { anchor: i, head: i + 4 } }); });
await page.keyboard.press(`${MOD}+k`);
const popup = { bg: await page.evaluate(() => getComputedStyle(document.querySelector('.popup')).backgroundColor), text: await contrast('.popup textarea'), confirm: await contrast('.popup-confirm') };
check('the comment box is dark and readable too', popup.bg !== 'rgb(255, 255, 255)' && popup.text >= 4.5 && popup.confirm >= 4.5, JSON.stringify(popup));
await page.screenshot({ path: path.join(S, 'look-dark.png') });
await page.keyboard.press('Escape');
await page.reload();
await page.waitForSelector('.cm-content');
check('the chosen theme is kept across a reload', (await theme()) === 'dark' && (await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) === darkBg);
const lightRatios = {};
await page.click('#theme-switch');
await page.waitForSelector('#preview .pv-block p');
await page.waitForTimeout(400);
for (const selector of READABLE) lightRatios[selector] = await contrast(selector);
const lowLight = Object.entries(lightRatios).filter(([selector, ratio]) => !(ratio >= (selector.includes('gutter') ? 1.5 : 4.5)));
check('switching back gives the light theme, readable as before', (await theme()) === 'light' && lowLight.length === 0, JSON.stringify(lightRatios));
await page.evaluate(() => localStorage.removeItem('txted.theme'));
await page.emulateMedia({ colorScheme: 'dark' });
await page.reload();
await page.waitForSelector('.cm-content');
check('with no choice stored, a dark system gives the dark theme', (await theme()) === 'dark');
await page.emulateMedia({ colorScheme: 'light' });
await frames();
check('and it follows the system when that changes', (await theme()) === 'light');

// Resizing
await page.waitForSelector('#sidebar .side-file');
check('sidebar and panel start at their default widths', (await width('#sidebar')) === 250 && (await width('#panel')) === 330);
await drag('#sidebar-resizer', 400);
check('dragging the sidebar edge resizes the sidebar', (await width('#sidebar')) === 400, String(await width('#sidebar')));
await drag('#sidebar-resizer', 20);
check('the sidebar cannot be dragged shut', (await width('#sidebar')) === 160, String(await width('#sidebar')));
const viewport = page.viewportSize().width;
await drag('#panel-resizer', viewport - 480);
check('dragging the panel edge resizes the panel', (await width('#panel')) === 480, String(await width('#panel')));
const usable = await page.evaluate(() => document.querySelector('.cm-content').getBoundingClientRect().width > 80 && document.getElementById('preview').getBoundingClientRect().width > 80);
check('source and preview keep a usable width in between', usable);
await page.reload();
await page.waitForSelector('#sidebar .side-file');
check('the widths are remembered', (await width('#sidebar')) === 160 && (await width('#panel')) === 480);
await page.locator('#sidebar-resizer').dblclick();
await page.locator('#panel-resizer').dblclick();
await frames();
check('double-click puts each back to its default', (await width('#sidebar')) === 250 && (await width('#panel')) === 330);
await button('Comments').click();
await button('Files').click();
check('a closed panel has no drag edge left behind', !(await page.locator('#sidebar-resizer').isVisible()) && !(await page.locator('#panel-resizer').isVisible()));

// Sorting the file tree
await button('Files').click();
await page.waitForSelector('#sidebar .side-file');
const names = () => page.locator('#sidebar .side-name').allTextContents();
check('files are sorted by name at first, folders first', (await names()).join() === 'sections,alpha.tex,beta.md,paper.md,refs.bib,zeta.md' && (await page.locator('#sidebar h2 select option').allTextContents()).join() === 'Name,Last modified,Type', (await names()).join());
check('sorted by name, no dates are shown', (await page.locator('#sidebar .side-age').count()) === 0);
await page.selectOption('#sidebar h2 select', 'modified');
await page.waitForSelector('#sidebar .side-age');
const ages = await page.locator('#sidebar .side-file .side-age').allTextContents();
check('"Last modified" puts the newest first and says how long ago', (await names()).join() === 'sections,zeta.md,beta.md,alpha.tex,paper.md,refs.bib' && ages.join() === '6 min,2 h,1 d,2 d,8 d', `${(await names()).join()} / ${ages.join()}`);
await page.reload();
await page.waitForSelector('#sidebar .side-age');
check('the chosen order is remembered', (await names())[1] === 'zeta.md' && (await page.inputValue('#sidebar h2 select')) === 'modified');
await page.selectOption('#sidebar h2 select', 'type');
await page.waitForFunction(() => document.querySelectorAll('#sidebar .side-age').length === 0);
check('"Type" groups the files by extension', (await names()).join() === 'sections,refs.bib,beta.md,paper.md,zeta.md,alpha.tex', (await names()).join());
await page.selectOption('#sidebar h2 select', 'name');

check('no console or page errors', errors.length === 0, errors.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
