// The Rebuild button of the LaTeX preview builds the PDF from nothing. Needs TeX.
// The case: a build file that an earlier run left broken gives an error that stays while the files stay as they are.
import fs from 'node:fs';
import path from 'node:path';
import { S, env, MOD, openEditor, check, failed, txted } from '../lib.mjs';
const proj = path.join(S, 'docs', 'rebuild-' + Date.now());
fs.mkdirSync(proj, { recursive: true });
const main = path.join(proj, 'main.tex');
fs.writeFileSync(main, '\\documentclass{article}\n\\begin{document}\nSome text \\ref{a}.\n\\section{One}\\label{a}\n\\end{document}\n');
const { browser, page, errors, docText } = await openEditor(main);
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('txted.layout', 'split'); });
await page.reload();
await page.waitForSelector('.pdf-page canvas', { timeout: 30000 });
const asked = [];
page.on('request', (request) => { if (request.url().includes('/api/latex/build')) asked.push(new URL(request.url()).searchParams.get('fresh')); });
const built = (which = '') => page.waitForResponse((response) => response.url().includes('/api/latex/build') && response.url().includes(which), { timeout: 60000 });
const quiet = () => page.waitForFunction(() => document.querySelector('.pdf-badge').hidden, null, { timeout: 15000 });
const status = () => page.evaluate(() => { const box = document.querySelector('.pdf-status'); return box.hidden ? '' : box.textContent; });
const save = async (text) => {
  const done = built();
  // After \end{document}: the paper stays the same, the file changes.
  await page.evaluate(() => { const { view } = window.txted; view.dispatch({ selection: { anchor: view.state.doc.length } }); view.focus(); });
  await page.keyboard.type(text);
  await page.keyboard.press(`${MOD}+s`);
  await done;
};

// What a run that was stopped half-way leaves: an .aux file cut in the middle of a line.
const builds = path.join(env.TXTED_HOME, 'build');
const [folder] = fs.readdirSync(builds).map((name) => path.join(builds, name)).filter((dir) => fs.existsSync(path.join(dir, 'main.aux')));
fs.writeFileSync(path.join(folder, 'main.aux'), '\\relax\n\\newlabel{a}{{1}{1');
await save('% one\n');
const stuck = await status();
check('the case: a correct paper fails because of the broken build file', /1 error/.test(stuck) && /File ended while scanning/.test(stuck), stuck.slice(0, 200));
// The source is right, so there is nothing to change and save. A build of unchanged files repeats the error.
const again = built();
await page.evaluate(() => window.dispatchEvent(new Event('focus')));
await again;
await quiet();
check('and an ordinary build of the unchanged files still lists the error', (await status()) === stuck, await status());

const before = await docText();
const done = built('fresh=1');
await page.click('.pdf-rebuild');
check('the cursor stays in the source when the button is clicked', await page.evaluate(() => window.txted.view.hasFocus));
await done;
await page.waitForFunction(() => document.querySelector('.pdf-badge.done'), null, { timeout: 30000 });
check('Rebuild asks for a build from nothing', asked.at(-1) === '1', JSON.stringify(asked));
check('and the paper builds again: no error is listed', (await status()) === '', await status());
const badge = await page.textContent('.pdf-badge');
check('the tag says it was built, as after any build', /^Built in \d+\.\d s$/.test(badge), badge);
check('the PDF is on screen', await page.evaluate(() => document.querySelectorAll('.pdf-page canvas').length > 0));
check('the build files are whole again', /\\newlabel\{a\}\{\{1\}\{1\}/.test(fs.readFileSync(path.join(folder, 'main.aux'), 'utf8')));
check('the document is as it was: not changed, not saved again', (await docText()) === before && fs.readFileSync(main, 'utf8') === before);
check('nothing was written beside the document', fs.readdirSync(proj).join() === 'main.tex', fs.readdirSync(proj).join());

await save('% three\n');
check('the next save is an ordinary build again', asked.at(-1) === null && (await status()) === '', JSON.stringify(asked));
check('no console or page errors', errors.filter((e) => !/Failed to load resource|access control checks/.test(e)).length === 0, errors.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
