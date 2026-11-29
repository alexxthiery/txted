// Source, Split and Preview: the divider, the reading layout, switching, reset to defaults.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, env } from '../lib.mjs';

const file = path.join(S, 'docs', 'ux-' + Date.now() + '.md');
const paragraphs = Array.from({ length: 120 }, (_, i) => `Paragraph number ${i} talks about topic${i} at some length so that it wraps over a couple of lines in each pane, with a {{ claim${i} [[note ${i}]] }} now and then.`);
fs.writeFileSync(file, '# Title\n\n' + paragraphs.join('\n\n') + '\n');
const { browser, page, errors } = await openEditor(file);
await page.evaluate(() => { localStorage.clear(); });
await page.reload();
await page.waitForSelector('.cm-content');
const button = (label) => page.locator(`#toolbar-buttons button:text-is("${label}")`);
const layout = () => page.evaluate(() => document.body.dataset.layout);
const shown = (selector) => page.evaluate((sel) => getComputedStyle(document.querySelector(sel)).display !== 'none', selector);
const share = () => page.evaluate(() => { const e = document.getElementById('editor').getBoundingClientRect(); const p = document.getElementById('preview').getBoundingClientRect(); return e.width / (e.width + p.width); });
const frames = (n = 4) => page.evaluate((count) => new Promise((resolve) => { let i = 0; const step = () => (++i >= count ? resolve() : requestAnimationFrame(step)); requestAnimationFrame(step); }), n);
// What each pane shows at its top edge, as a paragraph number.
const sourceTop = () => page.evaluate(() => { const { view } = window.txted; const block = view.lineBlockAtHeight(view.scrollDOM.scrollTop + 30); const m = view.state.doc.sliceString(block.from, block.to + 200).match(/Paragraph number (\d+)/); return m ? Number(m[1]) : -1; });
const previewTop = async () => { await frames(6); return page.evaluate(() => { const pane = document.getElementById('preview'); const box = pane.getBoundingClientRect(); let e = document.elementFromPoint(box.left + box.width / 2, box.top + 30)?.closest('.pv-block'); for (let i = 0; e && i < 4; i++, e = e.nextElementSibling) { const m = e.textContent.match(/Paragraph number (\d+)/); if (m) return Number(m[1]); } return -1; }); };
const cursorParagraph = () => page.evaluate(() => { const { view } = window.txted; const h = view.state.selection.main.head; const m = view.state.doc.sliceString(view.state.doc.lineAt(h).from, h + 80).match(/Paragraph number (\d+)/); return m ? Number(m[1]) : -1; });

// Toolbar
const groups = await page.evaluate(() => [...document.querySelectorAll('.toolbar-group')].map((g) => [...g.children].map((b) => b.textContent).join('|')));
check('toolbar buttons are grouped, layouts as one joined control', JSON.stringify(groups) === JSON.stringify(['Files|Outline', 'Save|Save as', 'Find|Comment|Markup', 'Source|Split|Preview', 'Comments|History|Settings']) && (await page.locator('.toolbar-group.segmented button').count()) === 3, JSON.stringify(groups));

// Divider
await button('Split').click();
await frames();
check('the split starts even, with a divider between the panes', Math.abs((await share()) - 0.5) < 0.02 && (await shown('#divider')));
const bar = await page.locator('#divider').boundingBox();
const area = await page.evaluate(() => { const e = document.getElementById('editor').getBoundingClientRect(); const p = document.getElementById('preview').getBoundingClientRect(); return { left: e.left, width: p.right - e.left }; });
await page.mouse.move(bar.x + 3, bar.y + 200);
await page.mouse.down();
await page.mouse.move(area.left + area.width * 0.3, bar.y + 220, { steps: 6 });
await page.mouse.up();
await frames();
check('dragging the divider gives the source 30% of the width', Math.abs((await share()) - 0.3) < 0.02, String(await share()));
const editorUsable = await page.evaluate(() => { const c = document.querySelector('.cm-content').getBoundingClientRect(); const e = document.getElementById('editor').getBoundingClientRect(); return c.width <= e.width && c.width > 100; });
check('the source text reflows inside its narrower pane', editorUsable);
const bar2 = await page.locator('#divider').boundingBox();
await page.mouse.move(bar2.x + 3, bar2.y + 200);
await page.mouse.down();
await page.mouse.move(area.left + 5, bar.y + 200, { steps: 6 });
await page.mouse.up();
check('a pane cannot be dragged shut', Math.abs((await share()) - 0.15) < 0.02, String(await share()));
await page.reload();
await page.waitForSelector('#preview .pv-block');
await frames();
check('the divider position is remembered', Math.abs((await share()) - 0.15) < 0.02 && (await layout()) === 'split', String(await share()));
await page.locator('#divider').dblclick();
await frames();
check('double-click on the divider splits evenly again', Math.abs((await share()) - 0.5) < 0.02, String(await share()));

// Reading mode: a click stays in the preview and remembers the place.
await button('Preview').click();
await frames();
const word = await page.evaluate(() => { const pane = document.getElementById('preview'); pane.scrollTop = pane.scrollHeight * 0.5; return null; });
await frames(6);
const point = await page.evaluate(() => { const pane = document.getElementById('preview'); const box = pane.getBoundingClientRect(); const block = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2).closest('.pv-block'); const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT); const node = walker.nextNode(); const range = document.createRange(); range.setStart(node, 2); range.setEnd(node, 8); const r = range.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, paragraph: Number(block.textContent.match(/Paragraph number (\d+)/)[1]) }; });
await page.mouse.click(point.x, point.y);
await frames();
check('a click in preview-only layout stays in the preview', (await layout()) === 'preview' && !(await shown('#editor')) && (await shown('#preview')));
check('the clicked place is kept as the cursor and marked', (await cursorParagraph()) === point.paragraph && (await page.locator('#preview .pv-here').textContent()).includes(`Paragraph number ${point.paragraph} `), `${await cursorParagraph()} vs ${point.paragraph}`);

const readingAt = await previewTop();
await button('Split').click();
await frames(6);
const cursorVisible = await page.evaluate(() => { const { view } = window.txted; const c = view.coordsAtPos(view.state.selection.main.head); const box = view.scrollDOM.getBoundingClientRect(); return !!c && c.top >= box.top && c.bottom <= box.bottom; });
check('opening the split shows the source at the place being read, with the clicked position in view', Math.abs((await sourceTop()) - readingAt) <= 2 && cursorVisible, JSON.stringify({ sourceTop: await sourceTop(), readingAt, cursorVisible }));

// Preview -> Source without clicking: the source opens where the preview was scrolled.
await button('Preview').click();
await frames(6);
await page.locator('#preview .pv-note').first().click();
check('clicking a comment note in preview-only layout opens it for editing', (await page.locator('.popup').count()) === 1 && (await layout()) === 'preview');
await page.keyboard.press('Escape');
await page.evaluate(() => { const pane = document.getElementById('preview'); pane.scrollTop = pane.scrollHeight * 0.8; });
await frames(6);
const far = await previewTop();
await button('Source').click();
await frames(6);
check('switching from Preview to Source opens the source where the preview was scrolled', far > 60 && Math.abs((await sourceTop()) - far) <= 2, JSON.stringify({ far, sourceTop: await sourceTop() }));

// Source -> Preview: the preview opens where the source was scrolled.
await page.evaluate(() => { const { view } = window.txted; view.scrollDOM.scrollTop = view.scrollDOM.scrollHeight * 0.25; });
await frames(6);
const from = await sourceTop();
await button('Preview').click();
await frames(8);
check('switching from Source to Preview opens the preview where the source was scrolled', from > 10 && Math.abs((await previewTop()) - from) <= 2, JSON.stringify({ from, previewTop: await previewTop() }));

// Reset to defaults
await button('Split').click();
await button('Settings').click();
const configFile = path.join(env.TXTED_HOME, 'config.json');
const setColor = (value) => page.locator('.settings-color input').evaluate((input, v) => { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); }, value);
await setColor('#0088cc');
await page.locator('.settings-width input').nth(1).fill('50');
await page.click('.settings-save');
await page.waitForFunction(() => document.querySelector('.settings-status').textContent.startsWith('Saved'));
const changed = JSON.parse(fs.readFileSync(configFile, 'utf8'));
await page.click('#panel button:text-is("Reset to defaults")');
const form = await page.evaluate(() => ({ color: document.querySelector('.settings-color input').value, widths: [...document.querySelectorAll('.settings-width input')].map((i) => i.value), note: document.querySelector('.settings-status').textContent }));
const untouched = JSON.parse(fs.readFileSync(configFile, 'utf8'));
check('Reset to defaults fills the form with the defaults and changes nothing yet', form.color === '#d9a400' && form.widths.join() === '105,72' && form.note.includes('Press Save settings') && untouched.color === '#0088cc' && untouched.lineWidth.preview === 50 && changed.color === '#0088cc', JSON.stringify(form));
await page.click('.settings-save');
await page.waitForFunction(() => document.querySelector('.settings-status').textContent.startsWith('Saved'));
const reset = JSON.parse(fs.readFileSync(configFile, 'utf8'));
const applied = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--cmt').trim());
check('saving after a reset writes the defaults and applies them', reset.color === '#d9a400' && reset.lineWidth.preview === 72 && reset.syntax.md.open === '{{ ' && applied === '#d9a400', JSON.stringify([reset.color, reset.lineWidth, applied]));
await page.screenshot({ path: path.join(S, 'ux.png') });

check('no console or page errors', errors.length === 0, errors.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
