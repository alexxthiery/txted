# Agent notes

Working log for txted.
Keep it current: correct an entry that is no longer true instead of adding a contradicting one.

## State (2026-11-28)

- v1 of `docs/plans/txted-v1.md` is built, then simplified and hardened; see Decisions.
- `npm run check` passes.
- Layout and test coverage per layer: `docs/dev/CODEMAP.md`.

## Not verified

- Opening a file from Finder through `Txted.app` end to end.
  The app builds, is signed, declares its file types and starts `txted` with the right path; macOS then waits for the user to allow access to the Dropbox folder, which an agent session cannot answer.
- The macOS save panel taking keyboard focus by itself. It opens above other windows in 0.4 s; whether typing works without a click first is unknown.
- The page shell (`commands.js`, `popup.js`, `banners.js`, `panels.js`, `settings.js`, `main.js`) has no test in the repository.
  It was checked with throwaway scripts driving a headless Chromium, kept outside the repository because a browser automation package is a new dependency the user has not approved.
- Linux (nothing was run there), Safari and Firefox (only Chromium was driven), input-method composition in the comment box.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Categories (`fix`, `?`, `note`) | removed; a comment is free text with one highlight color (`config.color`) | user: overkill |
| Config schema | `version: 2`; no migration from 1 | no version 1 file existed outside test folders |
| LaTeX syntax | `\cmt{text}{comment}` | compiles with `\newcommand{\cmt}[2]{#1}` |
| Comment box | text field, Cancel, Add (Enter, Esc); editing adds Remove comment | user request |
| Ways to comment | `Mod-k`, toolbar button, right-click on the selection | user request |
| Save as | macOS save panel via `osascript`; typed path elsewhere | user asked for real navigation |
| `dist/` | not tracked | a 1 MB bundle would change with every commit; the CLI reports a missing or stale bundle |
| Raw toggle key | `Mod-Shift-e` | `Mod-Shift-r` is the browser's hard reload |
| History of a replaced file | the server snapshots what the file holds before every write | must not depend on the page reading the file first |
| One server per state folder | `server.lock`, created atomically | two simultaneous `txted` calls each started a server and one became unreachable |
| Requests from other pages | refused by `Origin` / `Sec-Fetch-Site`; bodies must be JSON | a page on another local port is the same site, so the browser sends it our cookie |
| Markdown parser | a later `{{` restarts the search, in the text and in the comment | `$e^{{-x}}$ ... [[link]]` swallowed the next real comment and made parsing quadratic |
| Node version | 22 or later | `node --test` with a glob needs it |

## Gotchas

- CodeMirror merges adjacent edits made within 500 ms into one undo step; every programmatic change uses `isolateHistory.of('full')`. Test: `a comment change is its own undo step` in `test/edits.test.js`.
- A comment object holds positions of the document it was parsed from. After any document change it is stale; `edits.js` refuses stale comments and targets (`DOCUMENT_CHANGED`). Applying one corrupted text before that check existed.
- CodeMirror's word selection stops at a backslash, so in LaTeX `alpha` in `\alpha` is selected without it. `edits.js` extends the range over the backslash.
- CodeMirror's state layer and `@codemirror/view` import fine in plain Node; only `EditorView` instances need a browser. That is what makes `decorations.js`, `edits.js` and `disk.js` unit-testable.
- CodeMirror commands call `dispatch` detached from the view: a stand-in view must not use `this` (`fakeView` in `test/helpers.js`).
- An opaque `.cm-activeLine` background hides the selection, which is drawn behind the text. Keep it translucent.
- Markdown mode styles `[[...]]` as a link; `style.css` resets that inside comments.
- `activate` before `choose file name` in the save-panel script cost 2 s and did not bring the panel forward. Measured with a window-list poller: 2.4 s with, 0.4 s without.
- In AppleScript, `display alert ... message` makes `message` unusable as a variable name.
- A process started by a Finder-launched app blocks in `read()` on files under `~/Library/CloudStorage` until the user answers the macOS access prompt.
- `fetch` in Node refuses to set `Host`; the Host tests use `http.get`.
- `t.after` hooks run after the temp directory of `tempDir(t)` is gone; do not touch its files there.
- A long-running background server keeps serving old code. `txted <file>` restarts it when `bin/`, `server/` or `src/` is newer than its start time; `--foreground` does not.

## Known limits, left as they are

- The parser accepts comments with an empty text or empty comment written by hand; the editor never writes them.
- In LaTeX, a selection that ends inside a command name, inside `\(...\)`, or inside an environment still produces a file that does not compile.
- The access token is created once per state folder and never rotated.
- Snapshot files are created with default permissions; they are protected by the folder (`0700`), not individually.
- The 50 MB request limit (413) and the display helpers in `panels.js` have no test.
- A parsed comment calls its text `text` and its comment `body`; `txted comments` prints the latter as `comment`.
- `server/server.js` and `src/disk.js` sit slightly above the 200-line target.

## Ideas for later

- Render pane (markdown-it + KaTeX; `latexmk` + PDF view).
- A browser test suite in the repository, if a browser automation dependency becomes acceptable.
- Teach `/rewrite` to accept `}}` inside the commented text.
- `.desktop` launcher for Linux.
- Dark theme, Vim keys, quick-open for multi-file papers.
- A folder browser inside the page for Save as, if the system panel's focus behaviour turns out to be annoying.
