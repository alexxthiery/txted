// The line-width settings of the source and of the preview.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, env } from '../lib.mjs';

const file = path.join(S, 'docs', 'width-' + Date.now() + '.md');
fs.writeFileSync(file, '# Width\n\n' + 'A long paragraph of plain words that will certainly wrap over several lines in both panes. '.repeat(8) + '\n\n- first item\n- second item\n\nEnd.\n');
const { browser, page, errors } = await openEditor(file);
await page.evaluate(() => localStorage.setItem('txted.layout', 'split'));
await page.setViewportSize({ width: 2200, height: 900 }); // wide enough that the limits, not the window, decide
await page.reload();
await page.waitForSelector('#preview .pv-block p');
const widths = () => page.evaluate(() => ({ preview: Math.round(document.querySelector('#preview .pv-block p').getBoundingClientRect().width), source: Math.round(document.querySelector('.cm-content').getBoundingClientRect().width) }));
const setWidth = (index, value) => page.locator('.settings-width input').nth(index).fill(String(value));
const saved = () => JSON.parse(fs.readFileSync(path.join(env.TXTED_HOME, 'config.json'), 'utf8')).lineWidth;

await page.click('#toolbar-buttons button:text-is("Settings")');
check('settings show both line widths with their defaults', JSON.stringify(await page.locator('.settings-width input').evaluateAll((inputs) => inputs.map((i) => i.value))) === '["105","72"]' && (await page.textContent('#panel')).includes('characters per line'));
const before = await widths();

await setWidth(1, 40);
await page.click('.settings-save');
await page.waitForFunction(() => document.querySelector('.settings-status').textContent.startsWith('Saved'));
const narrow = await widths();
check('a smaller preview width narrows the preview at once and leaves the source alone', narrow.preview < before.preview * 0.7 && narrow.source === before.source && saved().preview === 40, JSON.stringify([before, narrow]));

await setWidth(0, 60);
await page.click('.settings-save');
await page.waitForFunction(() => document.querySelector('.settings-status').textContent.startsWith('Saved'));
const both = await widths();
check('a smaller source width narrows the source text', both.source < before.source * 0.7 && both.preview === narrow.preview && saved().source === 60, JSON.stringify(both));

await setWidth(1, 5);
await page.click('.settings-save');
await page.waitForSelector('.settings-status.error');
check('a width out of range is refused, naming the setting, and nothing changes', (await page.textContent('.settings-status')).includes('config.lineWidth.preview must be a whole number from 30 to 300') && saved().preview === 40 && (await widths()).preview === narrow.preview, await page.textContent('.settings-status'));

await page.reload();
await page.waitForSelector('#preview .pv-block p');
const reloaded = await widths();
check('the widths are kept across a reload', reloaded.preview === narrow.preview && reloaded.source === both.source, JSON.stringify(reloaded));
await page.screenshot({ path: path.join(S, 'width.png') });

// Put the defaults back for the other scratch suites.
await page.evaluate(async () => { const c = window.txted.config(); c.lineWidth = { source: 105, preview: 72 }; const r = await fetch('/api/config', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(c) }); if (!r.ok) throw new Error('restore failed'); });
check('no console or page errors', errors.filter((e) => !/Failed to load resource/.test(e)).length === 0, errors.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
