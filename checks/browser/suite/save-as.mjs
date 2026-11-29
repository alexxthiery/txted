// Save and Save as with a typed path (no system dialog).
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, env, MOD } from '../lib.mjs';

const dir = path.join(S, 'docs', 'saveas-' + Date.now());
fs.mkdirSync(dir);
const original = path.join(dir, 'draft.md');
const ORIGINAL = 'Original text on disk.\n';
fs.writeFileSync(original, ORIGINAL);
const { browser, page, errors, docText } = await openEditor(original);
const state = () => page.textContent('#file-state');
const waitSaved = () => page.waitForFunction(() => document.getElementById('file-state').textContent === 'Saved');
const type = async (text) => { await page.evaluate(() => { const { view } = window.txted; view.focus(); view.dispatch({ selection: { anchor: view.state.doc.length } }); }); await page.keyboard.type(text); };
// Answer the next dialogs in order; record what they said.
const dialogs = [];
let answers = [];
page.on('dialog', async (dialog) => { dialogs.push([dialog.type(), dialog.message(), dialog.defaultValue()]); const a = answers.shift(); if (a === null || a === undefined) await dialog.dismiss(); else await dialog.accept(a === true ? undefined : a); });

check('toolbar has Save and Save as', (await page.locator('#toolbar-buttons button').allTextContents()).slice(0, 2).join(',') === 'Save,Save as');

await type('Edited in the tab.');
check('edits are not written until saved', fs.readFileSync(original, 'utf8') === ORIGINAL && (await state()) === 'Modified');
await page.click('#toolbar-buttons button:has-text("Save") >> nth=0');
await waitSaved();
const afterSave = ORIGINAL + 'Edited in the tab.';
check('Save button writes the file', fs.readFileSync(original, 'utf8') === afterSave);

// Save as: cancel
await type(' More.');
answers = [null];
await page.keyboard.press(`${MOD}+Shift+S`);
await new Promise((r) => setTimeout(r, 600));
check('Save as asks for a path, prefilled with the current one; cancelling does nothing', dialogs.length === 1 && dialogs[0][0] === 'prompt' && dialogs[0][2] === original && fs.readdirSync(dir).length === 1 && (await state()) === 'Modified', JSON.stringify(dialogs));

// Save as: bare file name -> same folder, tab continues in the new file
const full = afterSave + ' More.';
answers = ['copy v2.md'];
await page.click('#toolbar-buttons button:has-text("Save as")');
await page.waitForFunction(() => document.title.startsWith('copy v2.md'));
await page.waitForSelector('.cm-content');
const copy = path.join(dir, 'copy v2.md');
check('a bare name is saved next to the original', fs.readFileSync(copy, 'utf8') === full);
check('the original keeps what it had on disk', fs.readFileSync(original, 'utf8') === afterSave);
check('the tab continues in the new file, saved', (await page.textContent('#file-name')) === 'copy v2.md' && (await state()) === 'Saved' && (await docText()) === full && new URL(page.url()).searchParams.get('path') === copy);
await type(' Third.');
await page.keyboard.press(`${MOD}+s`);
await waitSaved();
check('later saves go to the new file only', fs.readFileSync(copy, 'utf8') === full + ' Third.' && fs.readFileSync(original, 'utf8') === afterSave);

// Save as onto an existing file: refuse, then accept
const existing = path.join(dir, 'existing.tex');
fs.writeFileSync(existing, 'OLD CONTENT TO KEEP IN HISTORY\n');
dialogs.length = 0; answers = [existing, null];
await page.keyboard.press(`${MOD}+Shift+S`);
await page.waitForFunction(() => true);
await new Promise((r) => setTimeout(r, 500));
check('an existing target needs confirmation; declining leaves it alone', dialogs.length === 2 && dialogs[1][0] === 'confirm' && dialogs[1][1].includes('already exists') && fs.readFileSync(existing, 'utf8') === 'OLD CONTENT TO KEEP IN HISTORY\n' && (await page.textContent('#file-name')) === 'copy v2.md', JSON.stringify(dialogs));
answers = [existing, true];
await page.keyboard.press(`${MOD}+Shift+S`);
await page.waitForFunction(() => document.title.startsWith('existing.tex'));
await page.waitForSelector('.cm-content');
check('confirming replaces it and switches to it', fs.readFileSync(existing, 'utf8') === full + ' Third.' && (await page.textContent('#file-name')) === 'existing.tex');
const history = await page.evaluate((p) => fetch('/api/history?path=' + encodeURIComponent(p)).then((r) => r.json()), existing);
const oldest = await page.evaluate(([p, id]) => fetch(`/api/history/item?path=${encodeURIComponent(p)}&id=${id}`).then((r) => r.json()).then((j) => j.content), [existing, history.snapshots.at(-1).id]);
check('the replaced content is kept in history', oldest === 'OLD CONTENT TO KEEP IN HISTORY\n', oldest);

// Save as into a folder that does not exist: loud, nothing written, tab stays
dialogs.length = 0; answers = [path.join(dir, 'no-such-folder', 'x.md')];
await page.keyboard.press(`${MOD}+Shift+S`);
await page.waitForSelector('.banner-error');
check('a bad target shows an error and changes nothing', (await page.textContent('.banner-error')).includes('Save as failed, nothing was written') && (await page.textContent('#file-name')) === 'existing.tex' && !fs.existsSync(path.join(dir, 'no-such-folder')), await page.textContent('.banner-error'));

const unexpected = errors.filter((e) => !/Failed to load resource/.test(e));
check('no unexpected console or page errors', unexpected.length === 0, unexpected.join(' | '));
await page.screenshot({ path: path.join(S, 'saveas.png') });
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
