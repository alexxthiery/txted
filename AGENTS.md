# txted: agent instructions

Small Markdown/LaTeX editor with inline, agent-readable comments: a browser page (CodeMirror 6) served by a local Node server.
These instructions apply to any coding agent or contributor; nothing here is specific to one tool.

| What | Where |
|---|---|
| User documentation | `README.md` (what it is, pictures, install), `docs/manual.md` (everything in detail) |
| Comment grammar (the contract with agents that read comments) | `docs/comment-format.md` |
| Code map: files, layers, routes, how to add a preview | `docs/dev/CODEMAP.md` |
| Working log: state, decisions with their reasons, gotchas, known limits, ideas | `docs/dev/AGENT_NOTES.md` |
| Browser checks: what they cover, how to run and write them | `checks/browser/README.md` |
| Plans (records of what was approved, not kept up to date) | `docs/plans/` |

## Commands

| Task | Command |
|---|---|
| Install the locked packages and build | `npm ci` |
| Build the browser bundle | `npm run build` |
| Rebuild on change | `npm run dev` |
| Run unit tests | `npm test` |
| Build and test in one go | `npm run check` |
| Run the browser checks (once: `npm ci` and `npm run browsers` in `checks/browser/`) | `node checks/browser/run.mjs` |
| Measure typing and scrolling on long documents | `TXTED_ENGINE=webkit node checks/browser/measure.mjs` |
| Run the server in the terminal | `node bin/txted.js --foreground` |
| Try changes without touching real state | `TXTED_HOME=/some/temp/dir TXTED_NO_OPEN=1 TXTED_NO_DIALOG=1 node bin/txted.js <file>` (prints the URL), then the same with `--stop` instead of the file |

## Where code goes

The folder says which rule applies, and `test/layers.test.js` fails when a file imports from a layer above its own.
Put new logic in the lowest layer that can hold it: that is what makes it testable.

| Folder | What belongs there | May import |
|---|---|---|
| `src/text/` | Rules on plain text: text in, plain data out. No CodeMirror, no DOM. The server and the CLI import these files. | `src/text/` |
| `src/state/` | CodeMirror state: what is a comment, what a command changes. Runs in `npm test`. | text, state |
| `src/logic/` | Decisions that need the server or the user (saving, drafts). Everything outside the editor is passed in as `io`, so tests use stand-ins. | text, state, logic |
| `src/ui/`, `src/main.js` | What needs a browser: DOM wiring and drawing. Keep decisions out of it. | everything in `src/` |
| `src/styles/` | The stylesheet, one part per area. | |
| `server/`, `bin/` | The local server and the command line. Node built-ins only. | `server/`, `src/text/` |

## Rules

- Plain JavaScript ES modules. No framework, no TypeScript, no plugin system.
- To run, txted needs Node only. Packages (CodeMirror, markdown-it, KaTeX, pdf.js) are build-time: they are `devDependencies`, bundled into `dist/`. Nothing reachable from `bin/txted.js` may import a package.
- Adding, removing or updating a package changes three places together: `package.json`, `package-lock.json` (through `npm install`, never by hand) and the Dependencies table in `README.md`. `test/dependencies.test.js` fails when they disagree. A new package needs the owner's approval first.
- One responsibility per file. There is no line limit: split a file when it holds two responsibilities, not because it is long. Each file starts with a comment saying what it owns. Comments say why, not what.
- Fail early and loud. No silent fallback to defaults, no empty `catch`. Errors name the file, key or value at fault.
- Colors come from the CSS variables of `src/styles/theme.css`, never from a literal in a rule: a literal ignores the theme. The dark theme is one block of values there; the syntax colors of the source editor, for both themes, are in `src/ui/editortheme.js`.
- Settings are validated in `server/config.js` and nowhere else.
- The document is parsed in `src/state/decorations.js` (`commentField`) and nowhere else in the page.
- A comment is written only if it parses back identically (`commentProblem` in `src/text/comments.js`). Keep that property when changing the parser.
- A file is read and written with its own comment syntax, which `readComments` in `src/text/filesyntax.js` decides (its syntax line, else the syntax its comments are in, else that of its LaTeX paper, else the setting). Never parse a document with `config.syntax` directly: a file from a machine with other delimiters would lose its comments.
- Every programmatic document change is its own undo step (`isolateHistory`).
- A document is written only by an explicit save. Anything else that must survive (unsaved text, discarded text, replaced files) goes to `drafts/` or `history/` under the state folder, never into the document.
- Runtime state lives in `~/.txted/` (override with `TXTED_HOME`), never in the project folder.
- Errors the user can cause (bad path, binary file, invalid setting) are `InvalidInput` from `server/errors.js`, which the server answers with 400; anything else is a 500.
- Never log document contents.
- Project knowledge stays in `AGENTS.md` and `docs/`; no provider-specific folders.

Safety rules: the page holds a cookie that lets it write files, so nothing from a document or from disk may run in it.

- Text from a document reaches the page as HTML only through `src/text/mdpreview.js`, which escapes it; never enable raw HTML in the Markdown parser.
- A file of this machine is shown in a browser tab only through `server/viewfile.js`: pictures and PDFs as what they are, anything else as plain text. Never serve a local file with a type the browser would run as a page.
- The only programs the server starts are `latexmk` and `synctex` (`server/latex.js`), with an argument list and no shell, and never with shell escape. Their files go to `build/` under the state folder, never next to the document.
- The LaTeX preview shows the files on disk. Do not make it compile unsaved text by writing into the document folder.
- Every API route but the health check needs the cookie, and refuses requests that come from another page (`server/server.js`). A new route gets a test that it does.

## A change, start to finish

1. Read the Layers table and the relevant rows of the tree in `docs/dev/CODEMAP.md`; look in `docs/dev/AGENT_NOTES.md` for a gotcha on the area you touch.
2. Work in a separate working copy (`git worktree add`), with its own state folder (`TXTED_HOME`): see the first point under Verification.
3. Write the test first. A behaviour change in `src/text/`, `src/state/`, `src/logic/`, `server/` or `bin/` needs a unit test that fails without it; a change of the page needs a browser check that does.
4. `npm run check`, then `node checks/browser/run.mjs` when the page or the server changed.
5. If the change could cost time, measure before and after in WebKit (`checks/browser/measure.mjs`). Keep a change made for speed only if the numbers show the gain.
6. Update what the change makes untrue: `docs/manual.md` for what users see (and `README.md` when it changes the overview or a picture: `node checks/browser/screenshots.mjs` retakes them), `docs/dev/CODEMAP.md` for files and routes, `docs/dev/AGENT_NOTES.md` for a decision, a gotcha or a new limit.
7. Commit with a conventional message (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`) that says why; one topic per commit.

## Verification

- A person may be using txted from this very folder while you work, and the server reads `dist/` on every request: a build of unfinished page code is live for them at once. Develop and run the browser checks in a separate working copy, and build here only once they pass.
- `npm run check` must pass before a change is called done.
- Nothing may depend on the machine it was written on: no absolute path, no user name, no assumption about the time zone, the language, the speed, or what is installed. The unit tests pass with an empty home folder, a temp folder with spaces and accents in its name, a far time zone, and as root in a Linux container; keep it so.
- A test or check leaves nothing behind: no running server, no file outside its temp folder. Stop what you start before the temp folders are removed (`stopBeforeCleanup` in `test/cli.test.js`).
- Tests state the behaviour they protect and the bug they would catch; fixtures use `editorState('text with ‹selection› or ¦cursor')` from `test/helpers.js`.
- Safari is a first target, not an afterthought: run the browser checks in WebKit as well as Chromium (the runner does both). A JavaScript function that Chromium has may be missing there, Tab does not move to buttons by default, and a stylesheet rule that costs nothing in Chromium made every keystroke take 37 ms there.
- A change to the comment grammar or to the syntax line also updates `docs/comment-format.md` and the test `formatComment writes the documented syntax`.
- Tests that need TeX (`latexmk`, `synctex`) skip themselves when it is not installed, as on the GitHub runners; everything else about the LaTeX preview is tested with a stand-in process runner (`run` in `createLatex`).
- Tests and scripts must never open the system save dialog: it appears on the user's screen and waits. Pass a stand-in (`choosePath` in `createApp`, `run` in `chooseSavePath`, `io` in `createDiskSync`), or start the server with `TXTED_NO_DIALOG=1`. That variable and `TXTED_DEBUG` are read when the server starts; they do nothing on a `txted <file>` call that reuses a running server.
- After changing server code, the next `txted <file>` restarts a running server automatically; `--foreground` does not.

## Gotchas

- `dist/` is not tracked by git; `npm ci` and `npm install` build it (the `prepare` script).
- An installed copy (`npm install -g`) holds only what `files` in `package.json` lists. A new top-level folder that the program loads must be added there.
- The server authorises a browser with a cookie named after its port, set by `/open?token=...`. Tests must send that cookie; see `test/server.test.js`.
- CodeMirror merges adjacent edits made within 500 ms into one undo step unless told otherwise; see the undo test in `test/edits.test.js`.
- `checks/browser/` pins Playwright 1.53.0 on purpose: that release carries WebKit 18.5, the engine of Safari 18. A newer Playwright checks a newer Safari.
- `Txted.app` contains absolute paths to Node and to this folder. On macOS, `npm ci` in a git clone rebuilds it (`macos/on-install.sh`, from the `prepare` script); in a worktree or a copy without git it does not, so a working copy for a change never takes over the owner's app. `macos/make-app.sh` builds it by hand.
- In a folder synced by Dropbox or iCloud, keep `node_modules/` out of the sync. For Dropbox on macOS: `xattr -w 'com.apple.fileprovider.ignore#P' 1 node_modules`, again after each reinstall, and the same for `checks/browser/node_modules`.
