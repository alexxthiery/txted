// A LaTeX paper keeps one way of writing comments: a file of it that has none yet is written
// as its other files are, not as this machine is set. Its preamble defines one comment macro.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { S, openEditor, check, failed, txted, MOD } from '../lib.mjs';
import { hasTex } from '../hastex.mjs';

const NOTE_LINE = '% txted comments (matched braces): \\note{TEXT}{COMMENT}';
function paper(name, files) {
  const folder = path.join(S, 'docs', name);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), text);
  }
  return (file) => path.join(folder, file);
}

// A paper from colleagues who set \note, and whose preamble defines that macro alone.
const theirs = paper('their-paper', {
  'main.tex': '\\documentclass{article}\n\\newcommand{\\note}[2]{#1}\n\\begin{document}\n\\input{sections/a}\n\\input{sections/b}\n\\end{document}\n',
  'sections/a.tex': `% !TEX root = ../main.tex\n${NOTE_LINE}\n\\section{A}\nA \\note{claim}{cite} here.\n`,
  'sections/b.tex': '% !TEX root = ../main.tex\n\\section{B}\nNothing commented in this file yet.\n',
});
// A paper of this machine, written with the defaults before the delimiters were changed.
const mine = paper('my-paper', {
  'main.tex': '\\documentclass{article}\n\\newcommand{\\cmt}[2]{#1}\n\\begin{document}\nAn \\cmt{opening}{too long?} line.\n\\input{part}\n\\end{document}\n',
  'part.tex': 'A part without any comment so far.\n',
});
const alone = paper('no-paper', { 'fragment.tex': 'A fragment that no main document includes.\n' })('fragment.tex');

const { browser, page, errors, docText } = await openEditor(theirs('sections/b.tex'));
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('txted.layout', 'source'); localStorage.setItem('txted.panel', 'settings'); });
const open = async (file) => { await page.goto(txted(file)); await page.waitForSelector('.cm-content'); await page.waitForSelector('.settings-file'); };
const fileBox = () => page.locator('.settings-file').innerText();
const comment = async (needle, body) => {
  await page.evaluate((a) => { const { view } = window.txted; const i = view.state.doc.toString().indexOf(a); view.focus(); view.dispatch({ selection: { anchor: i, head: i + a.length } }); }, needle);
  await page.keyboard.press(`${MOD}+k`);
  await page.keyboard.type(body);
  await page.keyboard.press('Enter');
};
const save = async (file, needle) => {
  await page.evaluate(() => window.txted.view.focus());
  await page.keyboard.press(`${MOD}+s`);
  await page.waitForFunction(() => !document.title.startsWith('* '));
  return fs.readFileSync(file, 'utf8').includes(needle);
};

// Their paper, on a machine with the defaults
await open(theirs('sections/b.tex'));
check('a file without comments says that its first one will be written as the paper is', /No comments yet\. The first one is written \\note\{TEXT\}\{COMMENT\}: as in the other files of this paper\./.test(await fileBox()), await fileBox());
await comment('Nothing commented', 'really?');
check('the first comment is written with the macro of the paper, and the file says so below its "% !TEX" line',
  (await docText()) === `% !TEX root = ../main.tex\n${NOTE_LINE}\n\\section{B}\n\\note{Nothing commented}{really?} in this file yet.\n`, await docText());
check('from then on the file answers for itself', /Comments are written \\note\{TEXT\}\{COMMENT\}: as its syntax line says\./.test(await fileBox()), await fileBox());
check('saved, the file is read the same by "txted comments"', (await save(theirs('sections/b.tex'), '\\note{Nothing commented}')) && JSON.parse(txted('comments', theirs('sections/b.tex'))).comments[0].comment === 'really?');
await page.locator('#toolbar button:text-is("Comments")').click();
await page.waitForSelector('#panel .panel-file');
const heads = await page.locator('#panel .panel-file').evaluateAll((list) => list.map((e) => `${e.children[0].textContent}=${e.children[1].textContent}`));
check('the Comments panel lists the comments of both files of the paper', heads.join() === 'sections/a.tex=1,sections/b.tex=1', heads.join());
await page.locator('#toolbar button:text-is("Settings")').click();
if (hasTex) {
  // What the authors do on their own machines, without txted: only \note is defined.
  const out = path.join(S, 'own-build');
  let built = '';
  try {
    execFileSync('latexmk', ['-pdf', '-interaction=nonstopmode', '-halt-on-error', `-outdir=${out}`, 'main.tex'],
      { cwd: path.dirname(theirs('main.tex')), env: { ...process.env, PATH: `${process.env.PATH}:/Library/TeX/texbin:/usr/local/bin:/opt/homebrew/bin` }, stdio: 'pipe' });
  } catch (error) {
    built = String(error.stdout ?? error.message).split('\n').filter((line) => line.startsWith('!') || line.includes('Undefined')).join(' | ');
  }
  check('the paper still compiles for its authors, whose preamble defines \\note alone', built === '' && fs.existsSync(path.join(out, 'main.pdf')), built);
} else {
  console.log('SKIP  the authors\' own build of the paper: needs latexmk');
}

// A paper of this machine, after its delimiters were changed
await open(mine('part.tex'));
for (const [index, value] of ['\\todo{', '}{', '}'].entries()) await page.locator('#panel input.mono').nth(3 + index).fill(value);
await page.click('.settings-save');
await page.waitForFunction(() => document.querySelector('#panel > .settings-status').textContent.startsWith('Saved'));
check('new delimiters do not reach a paper that has comments: its next file is still written as the paper is', /No comments yet\. The first one is written \\cmt\{TEXT\}\{COMMENT\}: as in the other files of this paper\./.test(await fileBox()), await fileBox());
await comment('without any comment', 'add one');
check('and the comment is written that way, with no line: the paper is in the default syntax', (await docText()) === 'A part \\cmt{without any comment}{add one} so far.\n', await docText());

// A file of no paper
await open(alone);
check('a file that no main document includes follows the setting of this machine', /No comments yet\. The first one is written with your setting\./.test(await fileBox()), await fileBox());
await comment('fragment', 'whose?');
check('its first comment is written with the new delimiters, and brings its line and the definition of the macro', (await docText()) === '% txted comments (matched braces): \\todo{TEXT}{COMMENT}\n\\providecommand{\\todo}[2]{#1}% txted: the paper builds with comments in it\nA \\todo{fragment}{whose?} that no main document includes.\n', await docText());

check('no console or page errors', errors.length === 0, errors.join(' | '));
await browser.close();
process.exit(failed() ? 1 : 0);
