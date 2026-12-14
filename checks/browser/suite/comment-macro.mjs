// A LaTeX file gets the definition of its comment macro with its first comment, so that the paper builds
// outside txted too; not when the paper defines the macro already. The line goes with the last comment.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, MOD } from '../lib.mjs';

const LINE = '\\providecommand{\\cmt}[2]{#1}% txted: the paper builds with comments in it';
function paper(name, files) {
  const folder = path.join(S, 'docs', name);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.writeFileSync(path.join(folder, file), text);
  }
  return (file) => path.join(folder, file);
}
// A paper that defines no comment macro, as most do before their first comment.
const bare = paper('bare', {
  'main.tex': '\\documentclass{article}\n\\begin{document}\nAn opening line.\n\\input{chapters/one}\n\\end{document}\n',
  'chapters/one.tex': '% !TEX root = ../main.tex\n\\section{One}\nA claim in the chapter.\n',
});
// A paper whose preamble defines it: its chapters need nothing.
const ready = paper('ready', {
  'main.tex': '\\documentclass{article}\n\\newcommand{\\cmt}[2]{#1}\n\\begin{document}\n\\input{chapters/one}\n\\end{document}\n',
  'chapters/one.tex': '% !TEX root = ../main.tex\n\\section{One}\nA claim in the chapter.\n',
});

const { browser, page, errors, docText } = await openEditor(bare('chapters/one.tex'));
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('txted.layout', 'source'); });
const open = async (file) => { await page.goto(txted(file)); await page.waitForSelector('.cm-content'); await page.waitForFunction(() => !!window.txted); };
const comment = async (needle, body) => {
  await page.evaluate((a) => { const { view } = window.txted; const i = view.state.doc.toString().indexOf(a); view.focus(); view.dispatch({ selection: { anchor: i, head: i + a.length } }); }, needle);
  await page.keyboard.press(`${MOD}+k`);
  await page.keyboard.type(body);
  await page.keyboard.press('Enter');
};
const removeComment = async () => {
  await page.locator('.cm-cmt-chip').first().click();
  await page.locator('.popup button', { hasText: 'Remove comment' }).click();
};

await open(bare('chapters/one.tex'));
await comment('claim', 'cite');
const chapter = `% !TEX root = ../main.tex\n${LINE}\n\\section{One}\nA \\cmt{claim}{cite} in the chapter.\n`;
check('the first comment of a chapter also writes the definition of the macro, below its "% !TEX" line', (await docText()) === chapter, await docText());
await comment('chapter.', 'which');
check('a second comment adds no second definition', (await docText()).split(LINE).length === 2 && (await docText()).includes('\\cmt{chapter.}{which}'), await docText());
await page.evaluate(() => window.txted.view.focus());
await page.keyboard.press(`${MOD}+z`);
await page.keyboard.press(`${MOD}+z`);
check('undone, comment and definition go together', (await docText()) === '% !TEX root = ../main.tex\n\\section{One}\nA claim in the chapter.\n', await docText());
await comment('claim', 'cite');
await page.evaluate(() => window.txted.view.focus());
await page.keyboard.press(`${MOD}+s`);
await page.waitForFunction(() => !document.title.startsWith('* '));
check('saved, the file on disk holds both', fs.readFileSync(bare('chapters/one.tex'), 'utf8') === chapter);
await removeComment();
check('removing the last comment removes the definition with it', (await docText()) === '% !TEX root = ../main.tex\n\\section{One}\nA claim in the chapter.\n', await docText());

await open(bare('main.tex'));
await comment('opening', 'weak');
check('in a file that is a document, the definition comes after \\begin{document}',
  (await docText()) === `\\documentclass{article}\n\\begin{document}\n${LINE}\nAn \\cmt{opening}{weak} line.\n\\input{chapters/one}\n\\end{document}\n`, await docText());

await open(ready('chapters/one.tex'));
await comment('claim', 'cite');
check('a chapter of a paper whose preamble defines the macro gets no definition', (await docText()) === '% !TEX root = ../main.tex\n\\section{One}\nA \\cmt{claim}{cite} in the chapter.\n', await docText());

check('no console or page errors', errors.length === 0, errors.join(' | '));
await browser.close();
txted('--stop');
process.exit(failed() ? 1 : 0);
