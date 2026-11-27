# txted: agent instructions

Small Markdown/LaTeX editor with inline, agent-readable comments.
These instructions apply to any coding agent or contributor; nothing here is specific to one tool.

| What | Where |
|---|---|
| User documentation | `README.md` |
| Comment grammar (the contract with agents that read comments) | `docs/comment-format.md` |
| Code map | `docs/dev/CODEMAP.md` |
| Working log: decisions, gotchas, next steps | `docs/dev/AGENT_NOTES.md` |
| Plans | `docs/plans/` |

## Commands

| Task | Command |
|---|---|
| Install build dependencies | `npm install` |
| Build the browser bundle | `npm run build` |
| Rebuild on change | `npm run dev` |
| Run unit tests | `npm test` |
| Run the server in the terminal | `node bin/txted.js --foreground` |
| Try changes without touching real state | `TXTED_HOME=/some/temp/dir TXTED_NO_OPEN=1 node bin/txted.js <file>` (prints the URL) |

## Rules

- Plain JavaScript ES modules. No framework, no TypeScript, no plugin system.
- `server/` and `bin/` use Node built-ins only. The only runtime npm dependency is CodeMirror, used by `src/`.
- `src/comments.js` and `src/filetypes.js` have no DOM or CodeMirror imports: the CLI imports them.
- One responsibility per file; keep files under about 200 lines. Each file starts with a comment saying what it owns.
- Fail early and loud. No silent fallback to defaults, no empty `catch`. Errors name the file, key or value at fault.
- Settings are validated in `server/config.js` and nowhere else.
- The document is parsed in `src/decorations.js` (`commentField`) and nowhere else in the page.
- A comment is written only if it parses back identically (`commentProblem` in `src/comments.js`). Keep that property when changing the parser.
- Every programmatic document change is its own undo step (`isolateHistory`).
- Never log document contents.
- Runtime state lives in `~/.txted/` (override with `TXTED_HOME`), never in the project folder.
- Project knowledge stays in `AGENTS.md` and `docs/`; no provider-specific folders.

## Verification

- Any change to `src/comments.js`, `server/*.js`: `npm test` must pass, and a behaviour change needs a test that would fail without it.
- A change to the comment grammar also updates `docs/comment-format.md` and its test (`formatComment writes the documented syntax`).
- UI changes (`src/` other than the two pure modules) are checked in a real browser, not jsdom: load a `.md` and a `.tex` file, add, edit and remove a comment, undo, save, and compare the file on disk with `txted comments <file>`.
- After changing server code, the next `txted <file>` restarts a running server automatically; `--foreground` does not.

## Gotchas

- The project lives in a Dropbox folder. `node_modules/` carries the extended attribute `com.apple.fileprovider.ignore#P` so Dropbox does not sync it; set it again after deleting and reinstalling (`xattr -w 'com.apple.fileprovider.ignore#P' 1 node_modules`).
- `dist/` is not tracked by git; run `npm run build` after cloning.
- The server authorises a browser with a cookie named after its port, set by `/open?token=...`. Tests must send that cookie; see `test/server.test.js`.
- `Txted.app` contains absolute paths to Node and to this folder; rebuild it with `macos/make-app.sh` when either moves.
