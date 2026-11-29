// Takes the pictures shown in README.md, from the sample paper in docs/sample/.
// Not a check: run it when the look of txted changes, then look at the pictures.
//   node checks/browser/screenshots.mjs      writes docs/images/*.png
// WebKit, the engine of Safari, at twice the screen's sharpness. The sample is
// copied to the run's own folder first, so the files of the repository stay as they are.

import fs from 'node:fs';
import path from 'node:path';
import { S, MOD, openEditor } from './lib.mjs';
import { hasTex } from './hastex.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const OUT = path.join(ROOT, 'docs', 'images');
const WINDOW = { viewport: { width: 1280, height: 760 }, deviceScaleFactor: 2, reducedMotion: 'reduce' }; // no motion: the cursor does not blink
const sample = path.join(S, 'docs', 'ising');
fs.cpSync(path.join(ROOT, 'docs', 'sample'), sample, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });

/** Open a file of the sample with the given look; `storage` are the view preferences the page keeps in the browser. */
async function open(file, theme, storage) {
  const opened = await openEditor(path.join(sample, file), { ...WINDOW, colorScheme: theme });
  await opened.page.evaluate(({ theme, storage }) => {
    for (const [key, value] of Object.entries({ 'txted.theme': theme, 'txted.panel': '', 'txted.sidebar': '', 'txted.split': '0.5', ...storage })) localStorage.setItem(key, value);
  }, { theme, storage });
  await opened.page.reload();
  await opened.page.waitForSelector('.cm-content');
  return opened;
}

/** Put the cursor at the start of `text` in the source. */
const cursorAt = (page, text) => page.evaluate((needle) => {
  const { view } = window.txted;
  view.focus();
  view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf(needle) }, scrollIntoView: true });
}, text);

async function shoot(page, name, clip) {
  // The toolbar shows the folder of the open file: a temporary one here, with the name of this machine's user in it.
  await page.evaluate(() => { document.getElementById('file-path').textContent = '~/papers/ising/'; });
  await page.screenshot({ path: path.join(OUT, `${name}.png`), ...(clip ? { clip } : {}) });
  console.log(`wrote docs/images/${name}.png`);
}

// The paper, source beside its PDF with the comments as notes: once per theme.
if (hasTex) {
  for (const theme of ['light', 'dark']) {
    const { browser, page } = await open('paper/sections/introduction.tex', theme, { 'txted.layout': 'split', 'txted.pdf.zoom': '1', 'txted.pdf.notes': 'on' });
    await page.waitForSelector('.pdf-page canvas', { timeout: 120000 }); // the first build of the paper
    await page.waitForFunction(() => document.querySelectorAll('.pdf-note').length >= 2, null, { timeout: 30000 });
    await cursorAt(page, 'Its energy is');
    await page.waitForSelector('.pdf-mark');
    await page.evaluate(() => { document.getElementById('preview').scrollTop = 0; }); // the page from its title down
    await page.waitForFunction(() => document.querySelector('.pdf-badge').hidden, null, { timeout: 15000 }); // "Built in 0.6 s" differs from run to run
    await shoot(page, `hero-${theme}`);
    await browser.close();
  }
} else {
  console.log('skipped hero-light.png and hero-dark.png: the LaTeX preview needs latexmk and synctex');
}

// The whole paper at a glance: outline of every file on the left, comments of every file on the right.
{
  const { browser, page } = await open('paper/sections/mean-field.tex', 'light', { 'txted.layout': 'source', 'txted.sidebar': 'outline', 'txted.panel': 'comments' });
  await page.waitForFunction(() => document.querySelectorAll('#sidebar .side-heading').length >= 4 && document.querySelectorAll('#panel .panel-file').length >= 3);
  await cursorAt(page, 'Replacing each neighbour');
  await shoot(page, 'paper');
  await browser.close();
}

// Markdown: the source beside its typeset preview. Then the gesture everything is built around: select, comment.
{
  const { browser, page } = await open('notes.md', 'light', { 'txted.layout': 'split' });
  await page.waitForSelector('#preview .pv-block .katex');
  await cursorAt(page, 'Replacing each neighbour');
  // The preview from its first section down: no line cut in half at the top.
  await page.evaluate(() => { const pane = document.getElementById('preview'); pane.scrollTop = pane.children[1].offsetTop - 12; });
  await page.waitForTimeout(300);
  await shoot(page, 'markdown');

  await page.locator('#toolbar-buttons button', { hasText: /^Source$/ }).click();
  await page.evaluate(() => {
    const { view } = window.txted;
    const from = view.state.doc.toString().indexOf('the spins align');
    view.dispatch({ selection: { anchor: from, head: from + 'the spins align'.length }, scrollIntoView: true });
  });
  await page.keyboard.press(`${MOD}+k`);
  await page.waitForSelector('.popup textarea');
  await page.keyboard.type('true only in two dimensions or more: say so');
  const box = await page.locator('.popup').boundingBox();
  const top = Math.max(0, box.y - 160);
  await shoot(page, 'comment-box', { x: 0, y: top, width: box.x + box.width + 28, height: box.y + box.height + 28 - top });
  await browser.close();
}
