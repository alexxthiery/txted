// The Find button and the find and replace bar.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, MOD } from '../lib.mjs';

const file = path.join(S, 'docs', `find-${Date.now()}.md`);
fs.writeFileSync(file, '# Title\n\nThe cat sat. The cat slept.\n\nNo cat here? One more cat.\n');
const { browser, page, errors, docText } = await openEditor(file);
await page.evaluate(() => { localStorage.setItem('txted.layout', 'split'); localStorage.setItem('txted.panel', ''); localStorage.setItem('txted.sidebar', ''); });
await page.reload();
await page.waitForSelector('#preview .pv-block');
const find = page.locator('#toolbar-buttons button', { hasText: /^Find$/ });

check('the toolbar has a Find button that names its key', (await find.count()) === 1 && /Mod-f/.test(await find.getAttribute('title')));
await find.click();
await page.waitForSelector('.cm-search', { timeout: 3000 }).catch(() => {});
check('it opens the find and replace bar, ready to type in', (await page.locator('.cm-search').count()) === 1 && await page.evaluate(() => document.activeElement?.getAttribute('name') === 'search'));
await page.keyboard.type('cat');
await page.waitForTimeout(200);
check('typing a word marks every match in the source', (await page.locator('.cm-searchMatch').count()) === 4, String(await page.locator('.cm-searchMatch').count()));
await page.locator('.cm-search input[name="replace"]').fill('dog');
await page.locator('.cm-search button[name="replaceAll"]').click();
check('replace all changes them, as one step that undo takes back', (await docText()) === '# Title\n\nThe dog sat. The dog slept.\n\nNo dog here? One more dog.\n', await docText());
await page.evaluate(() => window.txted.view.focus());
await page.keyboard.press(`${MOD}+z`);
check('undo brings the text back', (await docText()).includes('The cat sat. The cat slept.') && !(await docText()).includes('dog'), await docText());
await page.keyboard.press('Escape');
await page.waitForTimeout(150);
check('Esc closes the bar', (await page.locator('.cm-search').count()) === 0);

// From the reading layout, where the source is hidden
await page.locator('#toolbar-buttons button', { hasText: /^Preview$/ }).click();
await page.waitForTimeout(150);
await find.click();
await page.waitForSelector('.cm-search', { timeout: 3000 }).catch(() => {});
check('in the Preview layout, Find brings the source back beside the preview and opens the bar there', (await page.evaluate(() => document.body.dataset.layout)) === 'split' && await page.locator('.cm-search').isVisible());

const unexpected = errors.filter((e) => !/Failed to load resource|access control checks/.test(e));
check('no unexpected console or page errors', unexpected.length === 0, unexpected.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
