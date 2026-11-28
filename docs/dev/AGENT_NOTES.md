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
- Linux in real use. A clean `npm ci` and the unit tests pass there (Node 22 and 24, in a container, 2026-11-28), but no browser was driven and opening the tab through `xdg-open` was not exercised.
- Firefox, real Safari (WebKit 18.5 was driven through Playwright: LaTeX preview, sidebar, themes, drafts, basic editing all pass), input-method composition in the comment box.
- LaTeX preview: only pdfLaTeX was run for real; the XeLaTeX and LuaLaTeX flags, a project `latexmkrc`, bibliographies (BibTeX, biber) and pinch zoom on a real trackpad were not exercised. Checked in Chromium only.
- `.github/workflows/check.yml` has never run: there is no remote yet. Its steps (`npm ci`, `npm test`) are the ones run by hand in the container.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Categories (`fix`, `?`, `note`) | removed; a comment is free text with one highlight color (`config.color`) | user: overkill |
| Config schema | `version: 2`; no migration from 1 | no version 1 file existed outside test folders |
| LaTeX syntax | `\cmt{text}{comment}` | compiles with `\newcommand{\cmt}[2]{#1}` |
| Comment box | text field, Cancel, Add (Enter, Esc); editing adds Remove comment | user request |
| Ways to comment | `Mod-k`, toolbar button, right-click on the selection | user request |
| Save as | macOS save panel via `osascript`; typed path elsewhere | user asked for real navigation |
| LaTeX preview | the real PDF: `latexmk` on the saved files, drawn with pdf.js, jumps through `synctex`; built on save, not while typing | exact output with every package; half-typed LaTeX would show errors all the time; a document is written only by an explicit save |
| LaTeX build files | `~/.txted/build/<hash of the main file>/` (`-outdir`) | the documents live in Dropbox; `.aux` files there are noise |
| Comments in the PDF | text in the comment color, through TeX code passed with `-usepretex`; the note itself is not shown | needs nothing in the document; a margin note breaks in floats, footnotes and math |
| Comments panel, LaTeX | lists the whole paper by file; this file's group comes from the editor, the others from the server, which reads a draft in place of the file when there is one | owner: on a `main.tex` made of `\input` lines the panel was empty; a comment just added in another file must not be missing |
| Outline, LaTeX | the whole paper in reading order; the server gives headings and `\input` lines per file (draft or disk), the page assembles them with the open file taken from the editor (`paperOutline`) | owner: on a `main.tex` made of `\input` lines the outline was empty; assembling in the page keeps the open file live without sending its text |
| Links in the PDF | areas over the page picture, made from the PDF's link annotations; a link click follows the link, any other click goes to the source; Back button after a jump | owner: a click on the table of contents did nothing |
| Packages | all are `devDependencies`, bundled into `dist/` by the `prepare` script; `files` lists what an installed copy holds; `.npmrc` makes npm refuse an old Node | to run, txted needs Node only, and one command (`npm ci`) gives a working program from a clean clone |
| `dist/` | not tracked | a 1 MB bundle would change with every commit; the CLI reports a missing or stale bundle |
| Raw toggle key | `Mod-Shift-e` | `Mod-Shift-r` is the browser's hard reload |
| History of a replaced file | the server snapshots what the file holds before every write | must not depend on the page reading the file first |
| One server per state folder | `server.lock`, created atomically | two simultaneous `txted` calls each started a server and one became unreachable |
| Requests from other pages | refused by `Origin` / `Sec-Fetch-Site`; bodies must be JSON | a page on another local port is the same site, so the browser sends it our cookie |
| Markdown parser | a later `{{` restarts the search, in the text and in the comment | `$e^{{-x}}$ ... [[link]]` swallowed the next real comment and made parsing quadratic |
| Node version | 22 or later | `node --test` with a glob needs it |
| Markdown preview | rendered in the page as a list of blocks, each with its source lines; only changed blocks are redrawn | measured: 95 kB with 1,600 formulas, 1.4 ms per keystroke, preview 68 ms later (60 ms of it a deliberate delay) |
| Preview and source | follow the cursor and jump on click; the two scrollbars are not linked | linked scrolling of panes with different heights is jittery |
| Math in the preview | KaTeX, through our own two markdown-it rules | fast, and no third-party plugin to keep alive |
| Comments in the preview | replaced by private-use marker characters before Markdown is parsed, turned into tags afterwards | the commented text is still rendered as Markdown |
| HTML in a document | never rendered; HTML comments (labels) hidden | the page can write files, so a document must not be able to script it |
| "Raw" button | renamed Markup | "raw" now means the source pane |
| Large Markdown files | only blocks within 1500 px of the visible area are drawn; the others are empty placeholders with a remembered or estimated height; block html is produced on first use | measured on 1 MB of math-heavy text: opening the split 1808 ms -> 36 ms, page elements 672,000 -> 14,000, preview scrolling 44 ms -> 17 ms per frame |
| Lists in the preview | one block per item, each in its own `<ul>` / `<ol start=n>` | a 3,000-item list as one block blocked 460 ms per keystroke; now none |
| Redraw delay | 60 ms, or four times the cost of the last redraw, up to 2 s | a giant table or paragraph is still one block (330 to 650 ms per redraw); typing must not be blocked by it |
| Line width | `config.lineWidth.source` and `.preview`, in characters, 30 to 300 | user request |
| Click in Preview layout | stays in the preview; only moves the (hidden) cursor and marks the block | user: reading should not be interrupted by a jump to the source |
| Switching layout | a pane that was hidden opens at the top line of the pane that was visible | the reader keeps their place in both directions |
| Split width | draggable divider, share kept in `localStorage` (`txted.split`), 15% to 85%, double-click for even | user request; it is a per-browser view preference, not a setting |
| Reset to defaults | fills the settings form from `defaults` in `GET /api/config`; applied only on Save | a slip must be harmless |
| Toolbar | four groups; the three layouts are one joined control | ten loose buttons were hard to scan |
| Left sidebar | Files and Outline, one at a time, toggled by two buttons at the left of the toolbar | left = where am I and where to go; right panel = about this document |
| Opening a file from the tree | the tab is reloaded on the other file (`Cmd`-click: new tab) | chosen over swapping documents in place, which would mean restructuring a page built around one document |
| Unsaved work when leaving a file | kept as a draft on the server (`drafts/`), restored as unsaved changes on return; no "save first?" question | user: comments must not be lost on a switch; a prompt can be answered wrongly, a draft cannot |
| Discarding a draft | its text goes to history first | "discard" must stay recoverable |
| Draft older than the file on disk | not applied; the user chooses, and typing on without choosing moves the old draft to history | neither version may silently win |
| Resizing | every edge between two areas is dragged the same way (`resize.js`); double-click resets; sidebar 160 to 600 px, panel 240 to 700 px | user: most panels should be resizable; one gesture everywhere |
| Theme | light / dark by a small disc at the far right; follows the system until used; all colors are CSS variables | user request; a literal color in a rule would ignore the theme |
| File order | a native drop-down in the Files header: Name, Last modified, Type; folders first; dates shown only when sorted by date | the standard control needs no explanation; the date makes the order self-evident |
| Outline | a line scan (`outline.js`), not the Markdown parser | must work for LaTeX and when the preview is closed; runs on every edit |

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
- markdown-it's list ranges include the blank line after the list; `mdpreview.js` trims it.
- The cost of a big preview is the page elements, not the rendering: KaTeX html is about 2 kB per formula, 25 MB for 1 MB of math-heavy Markdown. Parsing the whole document on each redraw costs about 14 ms per MB and is not worth optimising yet; a Web Worker running `mdpreview.js` (it is pure) is the next step if it ever is.
- A contrast check in the browser scripts found comment chips at 3.6:1 in the light theme (amber on pale amber); chip text is now mostly the text color. Worth re-running when colors change.
- The panel's resizer comes after the panel in the page and is placed before it with `order`, so that `#panel[hidden] + .resizer` can hide it without `:has()`.
- Restoring a draft dispatches a change while the page is still being assembled: the editor's update listener in `main.js` ignores updates until `ready`.
- The draft timer is injected (`io.later`) so tests fire it themselves; a real timer would make them wait or leak.
- `src/disk.js` is the largest module (save, save as, reload, watch); `saveAs` is the piece to move out next.
- A flex item with padding does not get its exact `flex-grow` share: the split share is therefore set as an explicit width on the source pane (`#editor`), inside `#panes`, with the preview taking the rest.
- Browser automation scrolls an element into view before clicking it; a check that reads a scroll position must not click something far away first.
- A drawn block is a `display: flow-root` box so that its margins are inside it; otherwise an emptied placeholder is smaller than the drawn block and the page jumps.
- Timing marks: `txted:preview-render`, `txted:preview-patch`, `txted:preview-reveal` (`performance.getEntriesByName`, or the browser's performance panel); `window.txted.preview` is the pane.
- A block's html must not depend on its position or on other blocks, or the cache returns stale html. The two known dependencies are handled: comment notes are part of the key, and a change of reference-link definitions clears the cache.
- `document.caretPositionFromPoint` and `caretRangeFromPoint` are both used in `mdview.js`; only the Chromium path has been exercised.
- `npm install -g <git url>` does not work (npm 11.11): npm runs the inner install with the global flag, the build tool is not installed, and `prepare` fails with `esbuild: command not found`. Do not advertise it. What works, both checked: clone, `npm ci`, `npm link`; or `npm pack`, then `npm install -g txted-<version>.tgz`, which installs one package and downloads nothing.
- In an installed copy the file dates come from unpacking, so `src/` can look newer than `dist/`. The "run npm run build" warning is therefore given only where `node_modules/` exists.
- Checking a release by hand: copy what git would publish (`git ls-files -co --exclude-standard`) to a temp folder, then `npm ci && npm test` there, on macOS and in `docker run --user node node:22-slim`. As root, permission tests would not mean anything.
- TeX does not create folders: with `-outdir`, `\include{sections/x}` fails on `sections/x.aux` unless `sections/` exists in the build folder. `latex.js` creates them from the include graph.
- latexmk does not rerun after a failed build when no source changed ("Nothing to do", exit 12); the log of the failed run is still there and is parsed again. It also does not notice a change of `-usepretex` (the comment color).
- TeX records the folder it ran in with links resolved (`/private/var` for `/var`, the CloudStorage path for `~/Dropbox`). `synctex view` is therefore asked with a path relative to that folder, and `toSource` translates the answer back to the spelling the editor uses.
- A page asks for a build each time it loads and each time the window gets the focus. That is a 70 ms no-op unless a file of the paper changed on disk; then it is a real TeX run, which looked like "a click rebuilt the PDF" to the owner while another program was editing the paper (2026-11-28). The build result now names the changed files (`changed`, from latexmk's `changed_user` list) and the badge shows them.
- TeX wraps log lines at 79 characters; builds run with `max_print_line=10000` so that `file:line: message` stays on one line.
- A server started from Finder (`Txted.app`) has a bare `PATH`: `latex.js` also searches the usual TeX folders.
- pdf.js 6: a document is released with `doc.loadingTask.destroy()`, not `doc.destroy()`; `page.render` takes `{canvas, viewport}`.
- pdf.js 6 viewports only have `convertToViewportPoint` and `convertToPdfPoint`; the `convertToViewportRectangle` of older versions is gone. Read `node_modules/pdfjs-dist/types/` before using a pdf.js function: this is the third one that differed from older documentation.
- A click on a PDF link must not reach the pane's click handler (which goes to the source) and must not take the focus from the editor: `pdflinks.js` stops the click and prevents the default of `mousedown`.
- pdf.js is imported from `pdfjs-dist/legacy/build/` (library and worker). The standard build calls `Map.prototype.getOrInsertComputed`, which Safari 18.5 lacks: the preview failed there with "getOrInsertComputed is not a function" (found by the owner, 2026-11-28). The legacy build carries its own polyfills.
- A WebKit of a given Safari version: install the Playwright release that shipped it (1.53.0 has WebKit 18.5) in a scratch folder. Never start `/Applications/Safari.app` itself from a script: it opens on the owner's screen.
- `pdfjs-dist` declares Node `>=22.13`, and `engine-strict` applies to dependencies too: hence `engines.node` here. It also brings an optional native package (`@napi-rs/canvas`, about 28 MB) that the build never uses.
- A preview that follows the disk must not be scrolled by typing or by a save: `preview.js` skips `cursorMoved()` after a refresh for it, and `texview.js` scrolls after a build only for the first PDF.
- The browser scripts act faster than a person: a click right after another races with the reveal of the first (120 ms pause, then a request). Wait before the next step.
- A long-running background server keeps serving old code. `txted <file>` restarts it when `bin/`, `server/` or `src/` is newer than its start time; `--foreground` does not.

## Known limits, left as they are

- The parser accepts comments with an empty text or empty comment written by hand; the editor never writes them.
- In LaTeX, a selection that ends inside a command name, inside `\(...\)`, or inside an environment still produces a file that does not compile.
- The access token is created once per state folder and never rotated.
- Snapshot files are created with default permissions; they are protected by the folder (`0700`), not individually.
- The 50 MB request limit (413) and the display helpers in `panels.js` have no test.
- A parsed comment calls its text `text` and its comment `body`; `txted comments` prints the latter as `comment`.
- `server/server.js` and `src/disk.js` sit slightly above the 200-line target.
- Markdown preview: no footnotes; a comment whose text spans several blocks is highlighted only in its first block; a comment inside an image description shows no note; images with a path relative to the document are not served, so they do not show.
- Markdown preview: a huge table or a huge unbroken paragraph is one block and costs a third to two thirds of a second per redraw. Rows as blocks, with column widths taken from the source, would fix tables.
- The browser's find does not see preview blocks that are not drawn.
- In Safari (WebKit), Tab in the comment box does not go to Cancel and Add: by default Safari skips buttons, so the focus leaves the box, which stays open; nothing is lost and Enter then does nothing until the box is clicked. `popup.js` could cycle the focus itself.
- The paper-wide comment list is fetched when the panel opens and when the window gets the focus, not while typing; comments of other files cannot be removed from the list, only opened.
- A draft is stored about a second after typing stops and when a file is left through txted; closing the tab or typing another address within that second loses it (WebKit logs the request it cut short).
- In WebKit the Markdown preview follows a keystroke in about 220 ms on a 95 kB document (150 ms in Chromium).
- LaTeX preview: no text layer (no selecting or searching in the PDF); jumps are exact to the line; errors are listed in the pane but not marked in the editor's gutter; `\import` and `\subimport` are not followed when looking for the main file; warnings (undefined references) are not shown; a comment's note is not shown in the PDF, only its text in color.
- LaTeX preview: line numbers are corrected for unsaved edits in the open file only (`lineMap`), not in other files of the project that have a draft.
- The toolbar holds ten buttons for a Markdown file and truncates the folder path on narrow windows.

## Ideas for later

- LaTeX: instant typeset preview of the formula under the cursor with KaTeX, using the macros of the preamble (the PDF only follows saves).
- LaTeX: compile while typing, from a shadow copy of the changed file; error marks in the editor gutter; a text layer in the PDF.
- `src/sidebar.js` is at 208 lines since the paper-wide outline; the file tree is the part to move out.
- `txted comments <file>` lists one file; a whole-paper listing for agents would reuse `server/texpaper.js`.
- Commenting from the rendered side: select text in the preview, press the comment key.
- A browser test suite in the repository, if a browser automation dependency becomes acceptable.
- Teach `/rewrite` to accept `}}` inside the commented text.
- `.desktop` launcher for Linux.
- One-line install: a workflow that attaches the `npm pack` tarball to a GitHub release, so that `npm install -g <tarball url>` works with no build on the user's side.
- Dark theme, Vim keys, quick-open for multi-file papers.
- A folder browser inside the page for Save as, if the system panel's focus behaviour turns out to be annoying.
