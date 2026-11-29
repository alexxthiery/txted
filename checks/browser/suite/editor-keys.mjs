// The editor keys that have no button: move and copy a line, next occurrence, comment out, go to line.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed, txted, MOD } from '../lib.mjs';

for (const [name, text] of [['keys.md', 'alpha\nbeta alpha\ngamma\n'], ['keys.tex', 'alpha\nbeta alpha\ngamma\n']]) {
  const file = path.join(S, 'docs', `${Date.now()}-${name}`);
  fs.writeFileSync(file, text);
  const { browser, page, docText } = await openEditor(file);
  await page.evaluate(() => { localStorage.setItem('txted.layout', 'source'); });
  await page.reload();
  await page.waitForSelector('.cm-content');
  const reset = (anchor, head = anchor) => page.evaluate(({ text, anchor, head }) => { const { view } = window.txted; view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor, head } }); view.focus(); }, { text, anchor, head });
  const kind = name.endsWith('.tex') ? 'LaTeX' : 'Markdown';

  await reset(7);
  await page.keyboard.press('Alt+ArrowUp');
  check(`${kind}: Alt-Up moves the line up`, (await docText()) === 'beta alpha\nalpha\ngamma\n', JSON.stringify(await docText()));
  await reset(7);
  await page.keyboard.press('Shift+Alt+ArrowDown');
  check(`${kind}: Shift-Alt-Down copies the line`, (await docText()) === 'alpha\nbeta alpha\nbeta alpha\ngamma\n', JSON.stringify(await docText()));
  await reset(0, 5);
  await page.keyboard.press(`${MOD}+d`);
  await page.keyboard.type('X');
  check(`${kind}: Cmd-D adds the next occurrence, and typing changes both`, (await docText()) === 'X\nbeta X\ngamma\n', JSON.stringify(await docText()));
  await reset(7);
  await page.keyboard.press(`${MOD}+/`);
  const commented = await docText();
  check(`${kind}: Cmd-/ turns the line into a comment of the language`, kind === 'LaTeX' ? commented === 'alpha\n% beta alpha\ngamma\n' : commented === 'alpha\n<!-- beta alpha -->\ngamma\n', JSON.stringify(commented));
  await reset(0);
  await page.keyboard.press(`${MOD}+Alt+g`);
  const asked = await page.locator('.cm-gotoLine, .cm-panel input').count();
  await page.keyboard.type('3');
  await page.keyboard.press('Enter');
  check(`${kind}: Cmd-Alt-G asks for a line number and goes there`, asked > 0 && await page.evaluate(() => { const { view } = window.txted; return view.state.doc.lineAt(view.state.selection.main.head).number === 3; }));
  await browser.close();
  txted('--stop');
}
process.exit(failed() ? 1 : 0);
