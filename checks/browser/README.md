# Browser checks

Checks of the txted page in real browser engines: WebKit, the engine of Safari, and Chromium, the engine of Chrome.
Each script opens files in a txted server of this working copy, acts as a person would (types, clicks, saves), and prints one `PASS` or `FAIL` line per behaviour.
They are what protects the part of txted that unit tests cannot reach: everything under `src/ui/`.

Nothing here is needed to install or use txted.
The folder has a package file of its own, so the `npm ci` of the repository root does not install Playwright.

## Run

Once:

```bash
cd checks/browser
npm ci            # Playwright, pinned
npm run browsers  # downloads the two browser engines, about 500 MB, into Playwright's cache
```

Then, from anywhere:

```bash
node checks/browser/run.mjs                        # every check, in WebKit then in Chromium (about 3 minutes)
node checks/browser/run.mjs links find             # only these scripts
TXTED_ENGINE=webkit node checks/browser/run.mjs    # one engine
node checks/browser/suite/links.mjs                # one script directly, with every PASS and FAIL line
TXTED_KEEP=1 node checks/browser/suite/links.mjs   # keep its folder (documents, state, pictures) and print where it is
```

The runner prints one line per script and the `FAIL` lines; it exits with 1 when something failed.
The checks that need TeX (`latexmk`, `synctex`) are skipped, and said to be, when it is not installed.

A run touches nothing of yours: each script works in a folder of its own under the system's temporary folder, with its own state folder (`TXTED_HOME`), its own server on its own port, and no system dialog (`TXTED_NO_DIALOG`).
It leaves nothing behind either: the server is stopped and the folder removed however the script ends, and the runner stops a script that hangs for five minutes.

The scripts run on macOS and on Linux; key presses use `MOD`, which is `Cmd` on a Mac and `Ctrl` elsewhere.
On Linux the container of the same Playwright release has both engines. Give it a copy of the repository, not your working folder: the packages it installs are Linux ones.

```bash
git clone . /tmp/txted-linux
docker run --rm --ipc=host -v /tmp/txted-linux:/app -w /app mcr.microsoft.com/playwright:v1.53.0-noble \
  sh -c "npm ci && npm test && cd checks/browser && npm ci && node run.mjs"
```

## What is covered

| Script in `suite/` | Covers |
|---|---|
| `open-save-reload` | opening, typing, saving, following a change of the file on disk |
| `comment-box`, `right-click` | adding, editing and removing comments with keys, buttons and the mouse |
| `file-syntax` | a file keeps the way its comments are written: someone else's delimiters, changing the delimiters here, rewriting a file, a syntax line that cannot be read |
| `find`, `editor-keys` | the Find button and bar; the editor keys that have no button |
| `layout`, `line-width`, `themes-and-panels` | Source / Split / Preview and the divider; settings; themes with readable contrast; resizable panels |
| `sidebar` | file tree, drafts kept when switching files, outline |
| `save-as`, `save-dialog` | Save as with a typed path, and through the system dialog (replaced by a stand-in) |
| `preview-comment` | a comment on text selected in the Markdown preview: key, right-click, button; widened to words, formulas, bold text and links; refused over two cells or on a box title |
| `markdown-preview`, `long-document`, `links` | rendering, math, comments, jumps; a 1 MB document; links and pictures |
| `pandoc-markdown` | a paper written for Pandoc: title block from the header of settings, TeX environments, boxes, hidden attributes, a citation that leads to its reference |
| `latex-preview`, `pdf-links`, `build-reason`, `pdf-notes` | the built PDF, its links, why it was rebuilt, comments as notes beside it (need TeX) |
| `pdf-note-span` | the note of a comment over several source lines marks all of its text in the PDF, built or just typed (needs TeX) |
| `rebuild` | the Rebuild button: a paper that keeps failing on a broken build file builds again from nothing (needs TeX) |
| `latex-engine` | a paper that loads fonts by name is typeset with LuaLaTeX without saying so (needs TeX) |
| `paper-comments`, `paper-outline` | the panels of a LaTeX paper made of several files |
| `comment-macro` | a LaTeX file gets the definition of its comment macro with its first comment and loses it with its last; not when the paper defines the macro |
| `paper-syntax` | a paper keeps one way of writing comments: the first comment of a file follows the paper, not the delimiters of this machine; the authors' own build still passes (that part needs TeX) |

`screenshots.mjs` is not a check either: it takes the pictures of the main `README.md` from the sample paper in `docs/sample/` and writes them to `docs/images/`.
Run it when the look of txted changes, look at the pictures, and commit them; two runs on the same machine give the same files.

`measure.mjs` is not a check: it prints how long a keystroke takes with the preview open, how soon the preview follows, and how smoothly it scrolls, on long documents.
Run it before and after a change that could cost time, in WebKit.

## Write one

```js
// One sentence: what this script covers. Add "Needs TeX." if it does.
import fs from 'node:fs';
import path from 'node:path';
import { S, openEditor, check, failed } from '../lib.mjs';

const file = path.join(S, 'docs', 'example.md');
fs.writeFileSync(file, '# Title\n\nSome text.\n');
const { browser, page, errors, docText } = await openEditor(file);

await page.keyboard.type('x');
check('typing marks the document as modified', (await page.textContent('#file-state')) === 'Modified');
check('no console or page errors', errors.length === 0, errors.join(' | '));

await browser.close();
process.exit(failed() ? 1 : 0);
```

- Name a check after the behaviour a person would notice, and give the third argument what was seen instead: it is all a failing run prints.
- Prove the check: run it against the code without your change and see it fail.
- Wait for what you expect (`page.waitForSelector`, `page.waitForFunction`), not for a time. A script acts faster than a person, and colors fade over 0.12 s.
- Judge what txted decides, not how fast the machine is: "the page asked at once" holds everywhere, "drawn within 100 ms" does not. Exact timings belong in `measure.mjs`.
- With Shift, write the letter in upper case: `` `${MOD}+Shift+S` ``. A lower-case letter is not what a keyboard sends, and on Linux the editor then sees `Ctrl-s`.
- `window.txted` in the page gives the editor (`view`), the comments and the config.
- Things that have bitten these scripts are under "Tests, browser checks and measuring" in `docs/dev/AGENT_NOTES.md`.

## Why Playwright 1.53.0

That release carries WebKit 18.5, the engine of Safari 18, which the owner uses.
A newer Playwright would check a newer Safari than the one in use.
