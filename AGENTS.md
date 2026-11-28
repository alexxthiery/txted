# txted: agent instructions

Small Markdown/LaTeX editor with inline, agent-readable comments.
These instructions apply to any coding agent or contributor; nothing here is specific to one tool.

| What | Where |
|---|---|
| User documentation | `README.md` |
| Comment grammar (the contract with agents that read comments) | `docs/comment-format.md` |
| Code map: files, layers, routes | `docs/dev/CODEMAP.md` |
| Working log: state, decisions, gotchas, ideas | `docs/dev/AGENT_NOTES.md` |
| Plans (records of what was approved, not kept up to date) | `docs/plans/` |

## Commands

| Task | Command |
|---|---|
| Install build dependencies | `npm install` |
| Build the browser bundle | `npm run build` |
| Rebuild on change | `npm run dev` |
| Run unit tests | `npm test` |
| Build and test in one go | `npm run check` |
| Run the server in the terminal | `node bin/txted.js --foreground` |
| Try changes without touching real state | `TXTED_HOME=/some/temp/dir TXTED_NO_OPEN=1 TXTED_NO_DIALOG=1 node bin/txted.js <file>` (prints the URL), then the same with `--stop` instead of the file |

## Where code goes

Read the Layers table in `docs/dev/CODEMAP.md` first.
Put new logic in the lowest layer that can hold it:

1. Pure text (`src/comments.js`, `src/textdiff.js`, `src/filetypes.js`): no imports from CodeMirror or the DOM. The CLI imports `comments.js` and `filetypes.js`.
2. Editor state (`src/decorations.js`, `src/edits.js`): CodeMirror state only, no DOM, so it runs in `npm test`.
3. Page logic (`src/disk.js`, `src/api.js`): decisions that need the server or the user; everything outside the editor is injected (`io`), so it runs in `npm test` with stand-ins.
4. Page shell (`src/commands.js`, `popup.js`, `banners.js`, `panels.js`, `settings.js`, `main.js`): DOM wiring only; keep decisions out of it.
5. Server (`server/`) and CLI (`bin/`): Node built-ins only.

## Rules

- Plain JavaScript ES modules. No framework, no TypeScript, no plugin system. The only runtime npm dependency is CodeMirror.
- One responsibility per file; keep files under about 200 lines. Each file starts with a comment saying what it owns.
- Fail early and loud. No silent fallback to defaults, no empty `catch`. Errors name the file, key or value at fault.
- Settings are validated in `server/config.js` and nowhere else.
- The document is parsed in `src/decorations.js` (`commentField`) and nowhere else in the page.
- A comment is written only if it parses back identically (`commentProblem` in `src/comments.js`). Keep that property when changing the parser.
- Every programmatic document change is its own undo step (`isolateHistory`).
- Never log document contents.
- Errors the user can cause (bad path, binary file, invalid setting) are `InvalidInput` from `server/errors.js`, which the server answers with 400; anything else is a 500.
- Runtime state lives in `~/.txted/` (override with `TXTED_HOME`), never in the project folder.
- Project knowledge stays in `AGENTS.md` and `docs/`; no provider-specific folders.

## Verification

- `npm run check` must pass before a change is called done.
- A behaviour change in layers 1, 2, 3 or 5 needs a test that would fail without it. Tests state the behaviour they protect and the bug they would catch; fixtures use `editorState('text with ‹selection› or ¦cursor')` from `test/helpers.js`.
- A change to the comment grammar also updates `docs/comment-format.md` and the test `formatComment writes the documented syntax`.
- Page-shell changes have no automated suite in the repository. Check them in a real browser, not jsdom: load a `.md` and a `.tex` file, add, edit and remove a comment, undo, save, save as, and compare the file on disk with `txted comments <file>`.
- Tests and scripts must never open the system save dialog: it appears on the user's screen and waits. Pass a stand-in (`choosePath` in `createApp`, `run` in `chooseSavePath`, `io` in `createDiskSync`), or start the server with `TXTED_NO_DIALOG=1`. That variable and `TXTED_DEBUG` are read when the server starts; they do nothing on a `txted <file>` call that reuses a running server.
- After changing server code, the next `txted <file>` restarts a running server automatically; `--foreground` does not.

## Gotchas

- The project lives in a Dropbox folder. `node_modules/` carries the extended attribute `com.apple.fileprovider.ignore#P` so Dropbox does not sync it; set it again after deleting and reinstalling (`xattr -w 'com.apple.fileprovider.ignore#P' 1 node_modules`).
- `dist/` is not tracked by git; run `npm run build` after cloning.
- The server authorises a browser with a cookie named after its port, set by `/open?token=...`. Tests must send that cookie; see `test/server.test.js`.
- `Txted.app` contains absolute paths to Node and to this folder; rebuild it with `macos/make-app.sh` when either moves.
- CodeMirror merges adjacent edits made within 500 ms into one undo step unless told otherwise; see the undo test in `test/edits.test.js`.
