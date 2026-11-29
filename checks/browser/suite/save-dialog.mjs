// Save as through the system dialog, which is replaced by a stand-in: none opens on screen.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, MOD } from '../lib.mjs';

const dir = path.join(S, 'docs', 'native-' + Date.now());
fs.mkdirSync(dir);
const original = path.join(dir, 'draft.md');
fs.writeFileSync(original, 'Original.\n');
const { browser, page, errors, docText } = await openEditor(original);
const dialogs = [];
page.on('dialog', async (d) => { dialogs.push(d.type()); await d.dismiss(); });
// Stand in for the system dialog: answer what the user "picked".
let answer = null; const asked = [];
await page.route('**/api/choose-save-path*', async (route) => {
  asked.push(route.request().postDataJSON());
  if (answer.status) return route.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify({ error: answer.error }) });
  return route.fulfill({ contentType: 'application/json', body: JSON.stringify(answer) });
});
const type = async (text) => { await page.evaluate(() => { const { view } = window.txted; view.focus(); view.dispatch({ selection: { anchor: view.state.doc.length } }); }); await page.keyboard.type(text); };
const settle = () => new Promise((r) => setTimeout(r, 400));

await type('Edited.');
answer = { available: true, path: null };
await page.click('#toolbar-buttons button:has-text("Save as")');
await settle();
check('the page asks the server for a path, sending the current file', asked.length === 1 && asked[0].path === original, JSON.stringify(asked));
check('a cancelled dialog writes nothing and shows no browser prompt', fs.readdirSync(dir).length === 1 && dialogs.length === 0 && (await page.textContent('#file-state')) === 'Modified');

const picked = path.join(dir, 'sub folder');
fs.mkdirSync(picked);
const target = path.join(picked, 'chosen name.md');
answer = { available: true, path: target };
await page.keyboard.press(`${MOD}+Shift+S`);
await page.waitForFunction(() => document.title.startsWith('chosen name.md'));
await page.waitForSelector('.cm-content');
check('the picked path is written and the tab continues there', fs.readFileSync(target, 'utf8') === 'Original.\nEdited.' && fs.readFileSync(original, 'utf8') === 'Original.\n' && dialogs.length === 0 && (await page.textContent('#file-path')).endsWith('sub folder/'));

const existing = path.join(dir, 'existing.md');
fs.writeFileSync(existing, 'OLD CONTENT\n');
answer = { available: true, path: existing };
await page.route('**/api/choose-save-path*', async (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(answer) }));
await page.keyboard.press(`${MOD}+Shift+S`);
await page.waitForFunction(() => document.title.startsWith('existing.md'));
await page.waitForSelector('.cm-content');
check('an existing file picked in the dialog is replaced without a second question', fs.readFileSync(existing, 'utf8') === 'Original.\nEdited.' && dialogs.length === 0, JSON.stringify(dialogs));
const history = await page.evaluate((p) => fetch('/api/history?path=' + encodeURIComponent(p)).then((r) => r.json()), existing);
const oldest = await page.evaluate(([p, id]) => fetch(`/api/history/item?path=${encodeURIComponent(p)}&id=${id}`).then((r) => r.json()).then((j) => j.content), [existing, history.snapshots.at(-1).id]);
check('its previous content is in history', oldest === 'OLD CONTENT\n', oldest);

await page.route('**/api/choose-save-path*', async (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'the save dialog failed: boom' }) }));
await page.keyboard.press(`${MOD}+Shift+S`);
await page.waitForSelector('.banner-error');
check('a failing dialog is reported', (await page.textContent('.banner-error')).includes('Save as failed, nothing was written: the save dialog failed: boom'));
const unexpected = errors.filter((e) => !/Failed to load resource/.test(e));
check('no unexpected console or page errors', unexpected.length === 0, unexpected.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
