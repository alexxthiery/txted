// Links and pictures of a Markdown document that point to local files, to documents, to the web.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, MOD } from '../lib.mjs';

const dir = path.join(S, 'docs', 'links-' + Date.now());
fs.mkdirSync(path.join(dir, 'code dir'), { recursive: true });
const notes = path.join(dir, 'notes.md');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAEklEQVR4nGP8z8Dwn4EBTDAAAB4MAv/0bm7mAAAAAElFTkSuQmCC', 'base64'); // 2 x 3 pixels
fs.writeFileSync(notes, [
  '# Notes', '', 'The script is [plot.py](code%20dir/plot.py), the old one is [gone](gone.py).', '',
  'See [chapter two](chapter%20two.md), the [web](https://example.org/x?y=1), a [page](page.html) and [this place](#notes).', '',
  '![a figure](fig.png)', '', 'Last paragraph.', '',
].join('\n'));
fs.writeFileSync(path.join(dir, 'code dir', 'plot.py'), 'import numpy as np\nprint("é")\n');
fs.writeFileSync(path.join(dir, 'chapter two.md'), '# Chapter two\n\nBack to the [notes](notes.md).\n');
fs.writeFileSync(path.join(dir, 'page.html'), '<script>document.title = "RAN"</script><b>bold</b>');
fs.writeFileSync(path.join(dir, 'fig.png'), PNG);

const { browser, page, errors, docText } = await openEditor(notes);
const context = page.context();
await context.route('https://example.org/**', (route) => route.fulfill({ contentType: 'text/html', body: '<title>outside</title>web page' }));
await page.evaluate(() => { localStorage.setItem('txted.layout', 'split'); localStorage.setItem('txted.panel', ''); localStorage.setItem('txted.sidebar', ''); });
await page.reload();
await page.waitForSelector('#preview .pv-block a');
const home = page.url();
const link = (text) => page.locator('#preview a', { hasText: text });
/** Click a link and return the tab it opened, or null when none opened within a second. */
async function opened(text) {
  const tab = context.waitForEvent('page', { timeout: 4000 }).catch(() => null);
  await link(text).click();
  const result = await tab;
  if (result) await result.waitForLoadState();
  return result;
}

// A picture beside the document
await page.waitForFunction(() => document.querySelector('#preview img')?.complete);
check('a picture beside the document shows in the preview', await page.evaluate(() => { const img = document.querySelector('#preview img'); return img.naturalWidth === 2 && img.naturalHeight === 3; }), await page.evaluate(() => document.querySelector('#preview img').src));

// A local file txted does not edit
const cursorBefore = await page.evaluate(() => window.txted.view.state.selection.main.head);
let tab = await opened('plot.py');
check('a link to a Python file opens it in a new tab, as text', tab !== null && new URL(tab.url()).pathname === '/api/view' && (await tab.textContent('body')).includes('import numpy as np') && (await tab.textContent('body')).includes('print("é")'), tab ? tab.url() : 'no tab');
check('the editor stays where it was: same page, same cursor', page.url() === home && (await page.evaluate(() => window.txted.view.state.selection.main.head)) === cursorBefore);
await tab?.close();

tab = await opened('gone');
const goneText = tab ? await tab.textContent('body') : '';
check('a link to a file that is not there says so in words, with the path', /txted cannot show this file: no such file/.test(goneText) && goneText.includes(path.join(dir, 'gone.py')) && !goneText.includes('{'), goneText);
await tab?.close();

tab = await opened('page');
check('a web page on disk is shown as its source and does not run', tab !== null && (await tab.textContent('body')).includes('<script>') && (await tab.title()) !== 'RAN', tab ? await tab.title() : 'no tab');
await tab?.close();

// The web
tab = await opened('web');
check('a web link opens in a new tab and the editor stays', tab !== null && tab.url() === 'https://example.org/x?y=1' && page.url() === home, tab ? tab.url() : 'no tab');
await tab?.close();

// A place in the document itself
const none = await opened('this place');
check('a link to a place in the document opens nothing and leaves the page', none === null && page.url().split('#')[0] === home.split('#')[0] && (await page.locator('.cm-content').count()) === 1);

// A document: opened in txted, unsaved work kept
await page.evaluate(() => { const { view } = window.txted; view.dispatch({ changes: { from: view.state.doc.length, insert: 'UNSAVED WORDS\n' } }); });
await link('chapter two').click();
await page.waitForFunction(() => document.title.replace('* ', '').startsWith('chapter two.md') && !!window.txted, null, { timeout: 8000 }).catch(() => {});
check('a link to another Markdown file opens it in txted, in the same tab', (await docText()).startsWith('# Chapter two') && new URL(page.url()).searchParams.get('path') === path.join(dir, 'chapter two.md'), page.url());
await page.waitForSelector('#preview .pv-block a');
await link('notes').click();
await page.waitForFunction(() => document.title.replace('* ', '').startsWith('notes.md') && !!window.txted, null, { timeout: 8000 }).catch(() => {});
check('and back: the unsaved words typed before leaving are there again', (await docText()).includes('UNSAVED WORDS') && fs.readFileSync(notes, 'utf8').includes('UNSAVED') === false, (await docText()).slice(-40));

// Cmd-click on a document: a new tab
await page.waitForSelector('#preview .pv-block a');
const second = context.waitForEvent('page', { timeout: 4000 }).catch(() => null);
await link('chapter two').click({ modifiers: [MOD] });
tab = await second;
if (tab) await tab.waitForSelector('.cm-content').catch(() => {});
check('with Cmd held, the other document opens in a new tab', tab !== null && new URL(tab.url()).searchParams.get('path') === path.join(dir, 'chapter two.md') && new URL(page.url()).searchParams.get('path') === notes, tab ? tab.url() : 'no tab');
await tab?.close();

const unexpected = errors.filter((e) => !/Failed to load resource|access control checks/.test(e));
check('no unexpected console or page errors', unexpected.length === 0, unexpected.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
