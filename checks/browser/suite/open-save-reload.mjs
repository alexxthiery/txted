// Opening a file, typing, saving, and following a change of the file on disk.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, MOD } from '../lib.mjs';

const file = path.join(S, 'docs', 'step3.md');
fs.writeFileSync(file, 'First line.\nSecond line.\n');
const { browser, page, errors, docText, text, url } = await openEditor(file);

check('title and state after load', (await page.title()) === 'step3.md - txted' && (await text('#file-state')) === 'Saved', await page.title());
check('url has no token after redirect', !page.url().includes('token='), page.url());

await page.click('.cm-content');
await page.keyboard.press(`${MOD}+ArrowDown`);
await page.keyboard.type('Typed in browser.');
check('typing marks the document modified', (await text('#file-state')) === 'Modified' && (await page.title()).startsWith('* '));

await page.keyboard.press(`${MOD}+s`);
await page.waitForFunction(() => document.getElementById('file-state').textContent === 'Saved');
check('Mod-s writes the file', fs.readFileSync(file, 'utf8') === 'First line.\nSecond line.\nTyped in browser.', JSON.stringify(fs.readFileSync(file, 'utf8')));

// External edit while clean: silent reload.
await new Promise((r) => setTimeout(r, 50));
fs.writeFileSync(file, 'First line.\nAGENT CHANGED THIS.\nTyped in browser.');
await page.waitForFunction(() => window.txted.view.state.doc.toString().includes('AGENT CHANGED THIS'), null, { timeout: 4000 });
check('external edit shows up while clean', (await text('#file-state')) === 'Saved' && (await page.locator('.banner').count()) === 0);

await page.keyboard.press(`${MOD}+z`);
check('undo brings back the text from before the reload', (await docText()).includes('Second line.') && (await text('#file-state')) === 'Modified', await docText());
await page.keyboard.press(`${MOD}+Shift+Z`);
check('redo returns to the disk version', (await docText()).includes('AGENT CHANGED THIS') && (await text('#file-state')) === 'Saved');

// External edit while dirty: conflict banner, keep mine.
await page.keyboard.type(' MINE');
fs.writeFileSync(file, 'External version.\n');
await page.waitForSelector('.banner-warning', { timeout: 4000 });
check('conflict banner offers both choices', (await text('.banner-warning')).includes('changed on disk') && (await page.locator('.banner-warning button').count()) === 2);
const mine = await docText();
await page.click('.banner-warning button:has-text("Keep mine")');
await page.waitForFunction(() => document.querySelectorAll('.banner').length === 0);
await page.click('.cm-content');
await page.keyboard.press(`${MOD}+s`);
await page.waitForFunction(() => document.getElementById('file-state').textContent === 'Saved');
check('keep mine then save overwrites the disk version', fs.readFileSync(file, 'utf8') === mine);

const history = await page.evaluate((p) => fetch('/api/history?path=' + encodeURIComponent(p)).then((r) => r.json()), file);
const contents = [];
for (const s of history.snapshots) contents.push(await page.evaluate(([p, id]) => fetch(`/api/history/item?path=${encodeURIComponent(p)}&id=${id}`).then((r) => r.json()).then((j) => j.content), [file, s.id]));
check('history kept the overwritten external version', contents.includes('External version.\n'), JSON.stringify(contents));
check('history has every distinct state (5)', contents.length >= 5, String(contents.length));

// Dirty + reload from disk.
await page.keyboard.type(' DISCARD');
fs.writeFileSync(file, 'Disk wins.\n');
await page.waitForSelector('.banner-warning', { timeout: 4000 });
await page.click('.banner-warning button:has-text("Reload from disk")');
await page.waitForFunction(() => window.txted.view.state.doc.toString() === 'Disk wins.\n');
check('reload from disk replaces the text and clears the banner', (await page.locator('.banner').count()) === 0 && (await text('#file-state')) === 'Saved');

const noCookie = await fetch(new URL('/api/file?path=' + encodeURIComponent(file), url));
check('API without cookie is refused', noCookie.status === 403);

await page.screenshot({ path: path.join(S, 'step3.png') });
check('no console or page errors', errors.length === 0, errors.join(' | '));
await browser.close();
process.exit(failed() ? 1 : 0);
