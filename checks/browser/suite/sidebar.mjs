// The left sidebar: file tree, drafts kept when switching files, outline.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, MOD } from '../lib.mjs';

const proj = path.join(S, 'docs', 'proj-' + Date.now());
fs.mkdirSync(path.join(proj, 'sections', 'deep'), { recursive: true });
const INTRO = ['# Introduction', '', 'Opening words.', '', '## Background', '', 'Some background text.', '', '### Details', '', 'Fine print here.', '', '## Method', '', 'How it is done.', ''].join('\n');
const intro = path.join(proj, 'sections', 'intro.md');
const paper = path.join(proj, 'paper.md');
fs.writeFileSync(intro, INTRO);
fs.writeFileSync(paper, '# Paper\n\nThe {{ main claim [[check]] }} is here.\n');
fs.writeFileSync(path.join(proj, 'notes.md'), 'notes\n');
fs.writeFileSync(path.join(proj, 'figure.png'), 'x');
fs.writeFileSync(path.join(proj, 'sections', 'deep', 'x.tex'), '\\section{Setting}\ntext\n\\subsection{Notation}\nmore\n');

const { browser, page, errors, docText } = await openEditor(intro);
const dialogs = [];
page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('.cm-content');
const button = (label) => page.locator(`#toolbar button:text-is("${label}")`);
const side = () => page.locator('#sidebar .side-item').allTextContents();
const state = () => page.textContent('#file-state');
const frames = (n = 4) => page.evaluate((count) => new Promise((resolve) => { let i = 0; const step = () => (++i >= count ? resolve() : requestAnimationFrame(step)); requestAnimationFrame(step); }), n);
const typeAtEnd = async (text) => { await page.evaluate(() => { const { view } = window.txted; view.focus(); view.dispatch({ selection: { anchor: view.state.doc.length } }); }); await page.keyboard.type(text); };
const opened = (name) => page.waitForFunction((n) => document.title.replace('* ', '').startsWith(n) && !!window.txted, name);

check('the sidebar is closed at first; its two buttons sit at the left of the toolbar', (await page.locator('#sidebar').isHidden()) && (await page.locator('#toolbar-left button').allTextContents()).join() === 'Files,Outline');

// Outline
await button('Outline').click();
check('the outline lists the headings, indented by level', JSON.stringify(await side()) === JSON.stringify(['Introduction', 'Background', 'Details', 'Method']) && JSON.stringify(await page.locator('#sidebar .side-heading').evaluateAll((items) => items.map((i) => i.style.paddingLeft))) === JSON.stringify(['10px', '24px', '38px', '24px']));
await page.locator('#sidebar .side-heading', { hasText: 'Details' }).click();
const at = await page.evaluate(() => { const { view } = window.txted; return [view.state.doc.lineAt(view.state.selection.main.head).text, view.hasFocus]; });
check('clicking a heading puts the cursor on it', at[0] === '### Details' && at[1], JSON.stringify(at));
check('the section holding the cursor is highlighted', (await page.locator('#sidebar .side-heading.current').textContent()) === 'Details');
await page.evaluate(() => { const { view } = window.txted; const i = view.state.doc.toString().indexOf('How it is done'); view.dispatch({ selection: { anchor: i } }); });
check('moving the cursor moves the highlight', (await page.locator('#sidebar .side-heading.current').textContent()) === 'Method');
await typeAtEnd('\n## Conclusion\n');
await page.waitForFunction(() => [...document.querySelectorAll('#sidebar .side-heading')].some((i) => i.textContent === 'Conclusion'), null, { timeout: 2000 });
check('a new heading appears in the outline as it is typed', (await side()).at(-1) === 'Conclusion');
await page.screenshot({ path: path.join(S, 'sidebar-outline.png') });

// Files
await button('Files').click();
await page.waitForSelector('#sidebar .side-file');
check('the file tree starts in the folder of the open file', JSON.stringify(await side()) === JSON.stringify(['deep', 'intro.md']) && (await page.locator('#sidebar .side-file.current').textContent()) === 'intro.md' && (await page.locator('#sidebar h2 span').textContent()) === 'sections', JSON.stringify(await side()));
await page.locator('#sidebar h2 button').click();
await page.waitForFunction(() => document.querySelector('#sidebar h2 span').textContent.startsWith('proj-'));
check('Up shows the parent folder, with the folder we came from open and only documents listed', JSON.stringify(await side()) === JSON.stringify(['sections', 'deep', 'intro.md', 'notes.md', 'paper.md']), JSON.stringify(await side()));

// Switching with unsaved work: no question, nothing lost, nothing written.
check('there is unsaved work before the switch', (await state()) === 'Modified' && fs.readFileSync(intro, 'utf8') === INTRO);
await button('Comments').click();
await page.locator('#sidebar .side-file', { hasText: 'paper.md' }).click();
await opened('paper.md');
await page.waitForSelector('#sidebar .side-file');
check('clicking a file opens it in the same tab without asking anything', dialogs.length === 0 && (await docText()).startsWith('# Paper') && (await state()) === 'Saved', JSON.stringify(dialogs));
check('the file that was left is untouched on disk', fs.readFileSync(intro, 'utf8') === INTRO);
check('the sidebar and the right panel are as they were', JSON.stringify(await side()) === JSON.stringify(['sections', 'deep', 'intro.md', 'notes.md', 'paper.md']) && (await page.textContent('#panel h2')) === 'Comments (1)' && (await page.locator('#sidebar .side-file.current').textContent()) === 'paper.md', JSON.stringify(await side()));
check('the file with unsaved work is marked in the tree', (await page.locator('#sidebar .side-file', { hasText: 'intro.md' }).locator('.side-draft').count()) === 1 && (await page.locator('#sidebar .side-draft').count()) === 1);
await page.screenshot({ path: path.join(S, 'sidebar-files.png') });

await page.locator('#sidebar .side-file', { hasText: 'intro.md' }).click();
await opened('intro.md');
check('coming back restores the unsaved work, as unsaved', (await docText()) === INTRO + '\n## Conclusion\n' && (await state()) === 'Modified' && (await page.textContent('.banner-info')).includes('were restored') && fs.readFileSync(intro, 'utf8') === INTRO, await page.textContent('#banners'));

// Discard: back to the disk text, and the discarded text is in History.
await page.locator('.banner button', { hasText: 'Discard them' }).click();
await page.waitForFunction(() => document.getElementById('file-state').textContent === 'Saved');
const history = await page.evaluate(async (p) => { const list = await (await fetch('/api/history?path=' + encodeURIComponent(p))).json(); return Promise.all(list.snapshots.map(async (s) => (await (await fetch(`/api/history/item?path=${encodeURIComponent(p)}&id=${s.id}`)).json()).content)); }, intro);
check('discarding goes back to the saved text and keeps the discarded text in History', (await docText()) === INTRO && history.includes(INTRO + '\n## Conclusion\n'), JSON.stringify(history.map((h) => h.length)));

// Draft survives a plain reload of the tab too, once stored.
await typeAtEnd('kept across reload');
await page.waitForFunction(() => window.txted && document.getElementById('file-state').textContent === 'Modified');
await new Promise((r) => setTimeout(r, 1200)); // the draft is stored after a short pause
await page.reload();
await opened('intro.md');
check('a reload of the tab loses nothing and asks nothing', (await docText()) === INTRO + 'kept across reload' && dialogs.length === 0, JSON.stringify(dialogs));

// The file changes on disk while a draft exists: a choice, not a silent winner.
await page.locator('#sidebar .side-file', { hasText: 'paper.md' }).click();
await opened('paper.md');
const AGENT = INTRO + 'Rewritten by an agent.\n';
fs.writeFileSync(intro, AGENT);
const later = new Date(Date.now() + 5000);
fs.utimesSync(intro, later, later);
await page.locator('#sidebar .side-file', { hasText: 'intro.md' }).click();
await opened('intro.md');
await page.waitForSelector('.banner-warning');
check('when the file changed on disk meanwhile, the disk version is shown and a choice is offered', (await docText()) === AGENT && (await state()) === 'Saved' && (await page.locator('.banner-warning button').allTextContents()).join('|') === 'Use my unsaved version|Keep the disk version');
await page.locator('.banner button', { hasText: 'Use my unsaved version' }).click();
check('"Use my unsaved version" puts my text back as unsaved; the file is still the agent\'s', (await docText()) === INTRO + 'kept across reload' && (await state()) === 'Modified' && fs.readFileSync(intro, 'utf8') === AGENT);
await page.evaluate(() => window.txted.view.focus());
await page.keyboard.press(`${MOD}+s`);
await page.waitForFunction(() => document.getElementById('file-state').textContent === 'Saved');
const after = await page.evaluate(async (p) => { const list = await (await fetch('/api/history?path=' + encodeURIComponent(p))).json(); return Promise.all(list.snapshots.map(async (s) => (await (await fetch(`/api/history/item?path=${encodeURIComponent(p)}&id=${s.id}`)).json()).content)); }, intro);
check('saving writes my version; the agent\'s version stays in History', fs.readFileSync(intro, 'utf8') === INTRO + 'kept across reload' && after.includes(AGENT));
await page.evaluate(() => window.dispatchEvent(new Event('focus')));
await page.waitForFunction(() => document.querySelectorAll('#sidebar .side-draft').length === 0, null, { timeout: 3000 });
check('after saving, the unsaved mark is gone from the tree', true);

// Cmd-click: new tab, this one stays.
const [second] = await Promise.all([page.context().waitForEvent('page'), page.locator('#sidebar .side-file', { hasText: 'notes.md' }).click({ modifiers: [MOD] })]);
await second.waitForSelector('.cm-content');
check('Cmd-click opens the file in a new tab and leaves this one alone', (await second.title()).startsWith('notes.md') && (await page.title()).startsWith('intro.md'));
await second.close();

// LaTeX outline, reached through the tree.
await page.locator('#sidebar .side-dir', { hasText: 'deep' }).click();
await page.waitForSelector('#sidebar .side-file:has-text("x.tex")');
check('clicking a folder opens it in place', (await side()).join() === 'sections,deep,x.tex,intro.md,notes.md,paper.md' && (await page.locator('#sidebar .side-dir.open').count()) === 2, (await side()).join());
await page.locator('#sidebar .side-file', { hasText: 'x.tex' }).click();
await opened('x.tex');
await page.waitForSelector('#sidebar .side-file');
check('the folder that was opened stays open after switching file', (await side()).includes('x.tex') && (await page.locator('#sidebar .side-file.current').textContent()) === 'x.tex');
await button('Outline').click();
check('a LaTeX file has an outline too', JSON.stringify(await side()) === JSON.stringify(['Setting', 'Notation']), JSON.stringify(await side()));

const unexpected = errors.filter((e) => !/Failed to load resource/.test(e));
check('no unexpected console or page errors, and no question was ever asked', unexpected.length === 0 && dialogs.length === 0, unexpected.join(' | ') + JSON.stringify(dialogs));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
