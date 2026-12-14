# Agent notes

Working log for txted: what was decided and why, what bit us, what is known to be missing.
Keep it current: correct an entry that is no longer true instead of adding a contradicting one.
"The owner" is the person who owns the repository and uses txted daily, in Safari on macOS.

## State (2026-11-29)

- Works for daily use on macOS: Markdown and LaTeX editing with comments, both previews, drafts, history, sidebar, themes.
- `npm run check` passes (299 unit tests). `node checks/browser/run.mjs` passes in WebKit 18.5 and Chromium (20 scripts, about 270 checks).
- Layout of the code and what each layer may use: `docs/dev/CODEMAP.md`. How to work on it: `AGENTS.md`.
- Not yet on GitHub when this was written; the workflow in `.github/` has never run.

## Not verified

- `sudo npm link` (Node from the nodejs.org installer) with the app step in `prepare`. npm runs scripts as the owner of the folder, so the app should be built for that user; not tried.
- Opening a file from Finder through `Txted.app` end to end.
  The app builds, is signed, declares its file types and starts `txted` with the right path; macOS then waits for the user to allow access to the Dropbox folder, which an agent session cannot answer.
- The macOS save panel taking keyboard focus by itself. It opens above other windows in 0.4 s; whether typing works without a click first is unknown.
- Real Safari and a real trackpad. Everything was driven through Playwright's WebKit 18.5; pinch zoom, momentum scrolling while the preview corrects its scroll position, and Safari's pop-up blocker on link clicks were not tried by hand.
- Firefox. Input-method composition in the comment box.
- Linux in real use. In a container (Node 22, 2026-11-29) a clean `npm ci`, the unit tests and the browser checks pass in WebKit and Chromium; the LaTeX preview was not run there (no TeX in the container), nor was opening the tab through `xdg-open`, nor a real desktop.
- LaTeX preview: pdfLaTeX, XeLaTeX (2026-12-03: a 40-page paper made by Pandoc) and LuaLaTeX (2026-12-05: that paper, a syllabus with fonts by name, and the `latex-engine` check: build, errors, jumps both ways) were run for real; a project `latexmkrc` and bibliographies (BibTeX, biber) were not exercised.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Categories (`fix`, `?`, `note`) | removed; a comment is free text with one highlight color (`config.color`) | user: overkill |
| Config schema | `version: 2`; no migration from 1 | no version 1 file existed outside test folders |
| LaTeX syntax | `\cmt{text}{comment}` | compiles with `\newcommand{\cmt}[2]{#1}` |
| Look of the Markdown preview (2026-11-29) | a typeset page: headings in the text face, formulas at 1.06 of the text size, tables with three rules and no grid, centred in the column (2026-12-03, owner asked), a short centred line for `---` | owner asked for a sleeker look; KaTeX's own 1.21 made formulas tower over Charter; easy to change back in `src/styles/markdown.css` |
| Look of the toolbar (2026-11-29) | buttons without a frame until pointed at, a tint when switched on, Source / Split / Preview in one trough; below 900 px the folder path goes and the buttons take rows of their own | ten framed buttons read as clutter, and in a narrow window they ran off the right edge |
| Source editor colors (2026-11-29) | own light set as well as the dark one: headings bold and not underlined, marks (`#`, `*`, backticks) and HTML comments grey | CodeMirror's default underlines headings and colors label comments orange |
| Comment box | text field, Cancel, Add (Enter, Esc); editing adds Remove comment | user request |
| Ways to comment | `Mod-k`, toolbar button, right-click on the selection | user request |
| Save as | macOS save panel via `osascript`; typed path elsewhere | user asked for real navigation |
| LaTeX preview | the real PDF: `latexmk` on the saved files, drawn with pdf.js, jumps through `synctex`; built on save, not while typing | exact output with every package; half-typed LaTeX would show errors all the time; a document is written only by an explicit save |
| LaTeX build files | `~/.txted/build/<hash of the main file>/` (`-outdir`) | documents often live in a synced folder (Dropbox, iCloud); `.aux` files there are noise |
| References into another document (`\externaldocument`) | the named main documents of the same folder are built first, one level deep, and their build folders are put in `TEXINPUTS` | owner, 2026-12-01: a second volume showed 1450 "??", since each main file has its own build folder and TeX found no `main.aux`; one level is enough, because xr reads only the `.aux` of the documents named |
| Comment syntax of a file (2026-12-01) | a file with comments keeps its syntax: read with its syntax line, else the default if it has comments in it, else the setting; the line is added with the first non-default comment and removed with the last; the setting only decides for files without comments | owner: a colleague who changes the delimiters would send files nobody else can read, and no extra file next to the document. The file describes itself, so nothing has to be agreed between people |
| Comment syntax of a paper (2026-12-01) | a file of a LaTeX paper that has no comments is read and written with the syntax of the paper: that of its first file, in reading order, that has comments (`sharedSyntax`); it comes after the file's own line and comments, before the setting; every file still gets its own line | owner asked what happens in papers made of several files: the first comment of a file was written with the setting of the machine, so a colleague's paper whose preamble defines `\note` alone got a `\cmt` and failed with "Undefined control sequence" in their own build (reproduced by `paper-syntax`). The preamble of a paper defines one macro, so the paper decides, not the machine |
| Pandoc's Markdown in the preview (2026-12-03) | the preview draws the header of settings as a title block, the amsmath display environments written without `$$`, fenced divs with a title as boxes, and hides attributes (`{#id .class}`), raw TeX lines and span markup; `--` is a dash; a link to `#id` leads to the place that carries `{#id}`. No YAML package: `frontmatter.js` reads title, subtitle, author and date only | owner opened a paper made for Pandoc (md-tex-pdf output) and saw the header as a page of settings, every `\begin{align*}` as source with stray italics, and `:::` lines as text. Papers are written for Pandoc here, so that is the dialect to draw; plain Markdown is unchanged apart from the dashes |
| Engine of a paper (2026-12-03, changed 2026-12-05) | "% !TEX program", else a `latexmkrc` with `$pdf_mode`, else the engine the files are written for (`writtenFor`, on all `.tex` files of the paper as one text: LuaLaTeX when it runs Lua, XeLaTeX when it loads what only XeLaTeX has, LuaLaTeX when it loads fonts by name, also inside an `\ifPDFTeX ... \else` branch), else pdfLaTeX | owner opened the `.tex` Pandoc made for XeLaTeX and got "Unicode character U+2500 not set up for use with LaTeX" from pdfLaTeX. The first rule sent every paper with fonts by name to XeLaTeX; two days later a syllabus written for LuaLaTeX (`\setmainfont{Source Serif Pro}`) stopped there: XeLaTeX finds a font by name only among the fonts of the system, LuaLaTeX also among those of the TeX installation, and it reads everything the Pandoc paper needs (same 40 pages; 7 s against 5 s for a first build). Not measured: the first LuaLaTeX run with a font by name on a machine, which builds its list of fonts and may come near the 120 s limit of a build |
| Definition of the comment macro (2026-12-13) | a LaTeX file gets `\providecommand{\cmt}[2]{#1}% txted: ...` with a comment when neither it nor another `.tex` file of the paper defines the macro, and loses it with its last comment (`src/text/commentmacro.js`); after `\begin{document}` when the file has one, else at the top | owner: comments may show in the output, but nothing may break; the paper's own build stopped at the first comment ("Undefined control sequence") unless a line was added to the preamble by hand. Per file, not a button that writes the main file: no click, a file builds wherever it is sent, and txted writes no file but the open one. After `\begin{document}` because the preamble of a subfile is skipped when the paper is built from its main file, and because a definition before the paper's packages makes a `\newcommand{\cmt}` in a style file fail. Checked with plain `latexmk`: document, `\input`, `\include`, input mid-paragraph, style file with `\newcommand`, subfile both ways, section title and caption with hyperref |
| Syntax line: form and place | an example on the words `TEXT` and `COMMENT` in a comment of the language (`% txted comments (matched braces): \note{TEXT}{COMMENT}`); written at the top after front matter or leading `%` lines, read on any line | owner wanted the file to explain its syntax to a reader; agents often read only the head of a file; a line that only counted at one place would stop working when someone writes above or below it |
| Changing the delimiters | never rewrites a file by itself; the open file gets its line if it needs one; rewriting is the button **Rewrite them as ...** in Settings, one file, one undo step | a setting must not change documents behind the user's back; the rewrite is refused as a whole when one comment cannot be written in the new syntax, since a file in two syntaxes loses one of them |
| Comments in the PDF | text in the comment color, through TeX code passed with `-usepretex`; the note itself is not shown. The rule of that code (2026-12-10): what builds with the paper's own `\newcommand{\cmt}[2]{#1}` builds in the preview. So no group around the text, the color put back by hand, and in a formula the macro is `#1` itself, uncolored | needs nothing in the document; a margin note breaks in floats, footnotes and math. The first code colored inside `\begingroup ... \endgroup`: owner asked whether comments on formulas still break things, and 7 of 22 tried ways did, in the preview only (a row of `align` or of a table, a comment across `&` or `\\`, one that ends inside a formula or a list it did not start in, an exponent) |
| Comments panel, LaTeX | lists the whole paper by file; this file's group comes from the editor, the others from the server, which reads a draft in place of the file when there is one | owner: on a `main.tex` made of `\input` lines the panel was empty; a comment just added in another file must not be missing |
| Outline, LaTeX | the whole paper in reading order; the server gives headings and `\input` lines per file (draft or disk), the page assembles them with the open file taken from the editor (`paperOutline`) | owner: on a `main.tex` made of `\input` lines the outline was empty; assembling in the page keeps the open file live without sending its text |
| Comments in the PDF | notes drawn by txted beside the pages, placed by a line lookup (`synctex`), not typeset by TeX | owner: comments must show in the PDF without a slow compile, and be clickable to amend or remove. A note is on screen about 25 ms after a comment is added; TeX margin notes would need a build, move the layout and break in floats |
| Links in the PDF | areas over the page picture, made from the PDF's link annotations; a link click follows the link, any other click goes to the source; Back button after a jump | owner: a click on the table of contents did nothing |
| Packages | all are `devDependencies`, bundled into `dist/` by the `prepare` script; `files` lists what an installed copy holds; `.npmrc` makes npm refuse an old Node | to run, txted needs Node only, and one command (`npm ci`) gives a working program from a clean clone |
| `Txted.app` on install (2026-12-04) | `npm ci` builds it on macOS: `prepare` runs `macos/on-install.sh`, which calls `make-app.sh` in a git clone only; a failed build fails the install | owner: Finder's Open With should need no step of its own. Rebuilding at every install keeps the paths to Node and the folder current. A worktree (changes) or a plain copy (release checks) would point the owner's app at a folder that is soon removed |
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
| README (2026-11-29) | a landing page: one line of pitch for researchers who work with AI agents, pictures, three steps, install; the reference moved to `docs/manual.md` | the owner wants colleagues to try it; a 326-line reference with no picture did not show what the tool is |
| Pictures of the README | taken by `checks/browser/screenshots.mjs` from `docs/sample/`, a made-up paper; the toolbar shows a neutral folder | reproducible when the look changes; nothing personal in them (the real temp path holds the user's name) |
| Folders of `src/` (2026-11-29) | one per layer (`text`, `state`, `logic`, `ui`), and `test/layers.test.js` fails on an import that climbs a layer | the rule lived in lists of file names in two documents; the test found one real breach at once (the page logic imported the banners) |
| Browser checks (2026-11-29) | in the repository, under `checks/browser/`, with a package file of their own holding Playwright | they protected every page change but lived in a temporary folder; the root `npm ci` installs nothing more than before |
| Playwright version | pinned to 1.53.0 | it carries WebKit 18.5, the engine of the owner's Safari; a newer one would check a newer Safari |

## Gotchas

### Editor and comments

- The example in a syntax line (`\note{TEXT}{COMMENT}`) has the shape of a comment, and the parser does not know TeX or HTML comments. Every parse of a whole document therefore goes through `readComments` or gets the text of `withoutSyntaxLine` (the line blanked, same length): counted as a comment in one place and not in another, it shifted every index between the editor and the Markdown preview.
- The syntax of a paper reaches the page once, with the file (`paperSyntax` in the reply of `GET /api/file`), and counts the drafts of the other files, as opening them would show them. `txted comments` and the build take the files as they are on disk. A failure to look the paper up is logged and the file opens without it: a folder that cannot be listed must not keep a file from opening.
- A subfile (`\documentclass[main.tex]{subfiles}`) is a main document for the preview, which builds it alone, but takes the comment syntax of the paper of the main file it names (`paperSyntax`): its preamble is that file's.
- Markdown has no project: nothing ties the files of a folder together, so the paper rule is LaTeX only. A rule on the files next to a Markdown file would guess.
- Without a syntax line, the default syntax is tried before the setting. The other order let a custom syntax that happens to match ordinary text take over a file written with the defaults.
- CodeMirror merges adjacent edits made within 500 ms into one undo step; every programmatic change uses `isolateHistory.of('full')`. Test: `a comment change is its own undo step` in `test/edits.test.js`.
- A comment object holds positions of the document it was parsed from. After any document change it is stale; `edits.js` refuses stale comments and targets (`DOCUMENT_CHANGED`). Applying one corrupted text before that check existed.
- CodeMirror's word selection stops at a backslash, so in LaTeX `alpha` in `\alpha` is selected without it. `edits.js` extends the range over the backslash.
- CodeMirror's state layer and `@codemirror/view` import fine in plain Node; only `EditorView` instances need a browser. That is what makes `src/state/` and `src/logic/` unit-testable.
- CodeMirror commands call `dispatch` detached from the view: a stand-in view must not use `this` (`fakeView` in `test/helpers.js`).
- An opaque `.cm-activeLine` background hides the selection, which is drawn behind the text. Keep it translucent.
- Markdown mode styles `[[...]]` as a link; `src/styles/editor.css` resets that inside comments.
- Restoring a draft dispatches a change while the page is still being assembled: the editor's update listener in `main.js` ignores updates until `ready`.
- The Find button runs whatever the editor has bound to `Mod-f` (`findAndReplace` in `commands.js`). Importing `openSearchPanel` would be plainer, but `@codemirror/search` is only installed as a dependency of `codemirror`; naming it in `package.json` is the owner's call. The bar is CodeMirror's own, restyled in `src/styles/editor.css`; the owner had found find and replace only by its key (2026-11-29).
- The comment box appears with a short fade and slide, done with `opacity` and `transform` only: `popup.js` measures the box as soon as it is shown, and a scale would falsify its size.
- The comment box moves the focus on Tab itself, round the box (`popup.js`): Safari, as it comes, does not stop at buttons, and the focus left the box.

### Saving, drafts, the server

- The draft timer is injected (`io.later`) so tests fire it themselves; a real timer would make them wait or leak.
- An ordinary request sent while the page goes away is dropped by Safari (it logs "due to access control checks"): the draft of the last second of typing was lost on a quick reload. Drafts stored on `visibilitychange` are sent with `keepalive`, which browsers allow up to 64 kB.
- "Is the code newer than the bundle, or than the running server?" looks at every file under `src/`, `server/` and `bin/`, however deep (`newestMtime` in `bin/txted.js`). The date of a folder does not move when a file in it is edited: when `src/` got sub-folders, edits went unnoticed until a test said so.
- A long-running background server keeps serving old code. `txted <file>` restarts it when `bin/`, `server/` or `src/` is newer than its start time; `--foreground` does not.
- `fetch` in Node refuses to set `Host`; the Host tests use `http.get`.

### Markdown preview

- markdown-it's list ranges include the blank line after the list; `mdpreview.js` trims it.
- An identifier of the document (`{#ref-1}`) is never written into the page as an `id`: the page has identifiers of its own (`#preview`, `#panel`), and far blocks are not drawn anyway. It stays on its token (`meta.id`), `render` collects where each one is, and `lineOf` answers a click on a link to it (`positionAt` in `mdview.js`).
- A TeX environment is display math only when it closes before a blank line. Without that rule a `\begin{align*}` being typed took everything down to the `\end{align*}` of the next formula, on every keystroke.
- A comment stands in the Markdown text as private-use characters around the commented text while it is parsed. A block rule that looks at the start of a line must look behind them: `{{ \begin{align} ... \end{align} [[note]] }}` was a paragraph of TeX source until `blockEnvironment` got `unseen`. `$$` blocks did not have the problem: behind a marker they are read by the inline rule.
- KaTeX numbers a formula by itself, so each numbered environment would be (1), and it stops on `\label`: `mdmath.js` gives it the starred environment without labels. It has no `multline`, `flalign`, `eqnarray`.
- The header of settings is a header only when a setting (`key: value`) or a YAML comment stands right below its `---`: a document that starts with a rule and has another rule below must keep the text between them. `outline.js` uses the same function; `lineInsertion` in `filesyntax.js` has a looser pattern of its own, which only decides where the syntax line goes.
- A caption is a paragraph that starts with `**Table` and stands right above a table (the form the owner's papers use). Its drawing depends on the block after it, so being a caption is part of the block's key. Pandoc's own `Table: ...` and `: ...` captions are not read.
- The class of a fenced div comes from the document: it reaches the page with a prefix (`pv-box-`) and only if it is plain letters, digits, `_` and `-`.
- The cost of a big preview is the page elements, not the rendering: KaTeX html is about 2 kB per formula, 25 MB for 1 MB of math-heavy Markdown. Parsing the whole document on each redraw costs about 14 ms per MB and is not worth optimising yet; a Web Worker running `mdpreview.js` (it is pure) is the next step if it ever is.
- A flex item with padding does not get its exact `flex-grow` share: the split share is therefore set as an explicit width on the source pane (`#editor`), inside `#panes`, with the preview taking the rest.
- Timing marks: `txted:preview-render`, `txted:preview-patch`, `txted:preview-reveal` (`performance.getEntriesByName`, or the browser's performance panel); `window.txted.preview` is the pane.
- A block's html must not depend on its position or on other blocks, or the cache returns stale html. The two known dependencies are handled: comment notes are part of the key, and a change of reference-link definitions clears the cache.
- `document.caretPositionFromPoint` and `caretRangeFromPoint` are both used in `mdclick.js`.
- WebKit lays out every child that starts its own formatting context again on each layout pass (`display: flow-root`, `overflow: hidden`, `contain: layout`, a flex container: all measured), about 16 microseconds each. With 2000 `.pv-block` elements that was 33 ms for every keystroke in the source and for every preview redraw, and 24 frames per second when scrolling the preview; Chromium does not have this cost. The blocks are plain blocks now, with a hair of padding to keep margins inside. Do not put such a rule on the items of a long list.
- A drawn Markdown block is rarely as tall as its placeholder was, so drawing blocks above the visible part moves the text. `mdview.js` holds a visible block still itself (the cursor's, else the one at the top edge): the browser's own scroll anchoring gives up when the anchor is the placeholder that changes, which left the cursor's block out of view after a far jump and made text jump by up to 80 px per frame when scrolling up in WebKit.
- One call of an IntersectionObserver callback can report the same element twice, near and then far, when the page was busy. Acting on each report in turn left a far block drawn for good: `mdview.js` keeps the last report per block.
- The Markdown renderer marks the first item of each list (`first`), and that is part of the block's key: items are separate blocks, so without it a list that follows another list had no space above it.
- Links and pictures in the Markdown preview (2026-11-29): an address without a scheme is a file relative to the document (`links.js`), never a page of the txted server. Before, the browser asked the server for it and the owner got `{"error":"no such route: GET /plot.py"}`; a web link replaced the editor tab. `followlink.js` catches the click in the capture phase, before the pane's handler takes it for a jump to the source. Local files that are not documents come through `GET /api/view`, which must never serve HTML as HTML: the page's origin holds the cookie that writes files. An address that starts with `/` is a file path too, so a document cannot link to a route of the server.
- `window.open` must be called in the click handler itself, not after an `await`: Safari blocks a tab opened later. That is why a missing file is reported by the opened tab (plain text from the server) and not checked first by the page.

### LaTeX preview and the PDF

- TeX does not create folders: with `-outdir`, `\include{sections/x}` fails on `sections/x.aux` unless `sections/` exists in the build folder. `latex.js` creates them from the include graph.
- latexmk does not rerun after a failed build when no source changed ("Nothing to do", exit 12); the log of the failed run is still there and is parsed again. It also does not notice a change of `-usepretex` (the comment color).
- The TeX code that colors comments (`pretexFor`): each part is there for a build that failed without it. A group around the text stops at `&` and `\\` ("Extra }, or forgotten \endgroup"). Anything unexpandable before the text stops `x^\cmt{2}{..}` ("Missing { inserted"), hence `\ifmmode` choosing `#1` by expansion alone, and no color inside formulas. Not robust, the macro was written into the `.toc` with `\current@color` expanded to its value, which then printed in the table of contents. With hyperref, the bookmark of a title ran into a loop on `\global\let` ("TeX capacity exceeded"), hence `\pdfstringdefDisableCommands`. `\txted@restore` repeats itself with `\aftergroup` while the group level is above the one the comment started at: without it, a comment that ends inside a formula left the rest of the paragraph in the comment color. Test: `a real build: a comment builds in the preview wherever it builds with the paper's own definition`. Checked by eye in pdfLaTeX, XeLaTeX and LuaLaTeX, not by a test: which text is colored.
- latexmk records an `.aux` file that `\externaldocument` did not find as missing from the build folder and from the document folder, and never looks along `TEXINPUTS`: once the file can be found it still answers "Nothing to do". `latex.js` passes `-g` once per document and `.aux` file when the `.fls` of the last run does not name the file. After that run the file is a recorded input, and latexmk follows its changes by itself.
- A main document can be typeset for itself and for a document that reads its labels at the same moment. Runs on one document go one after the other (`turns` in `latex.js`); a run never waits for another document, so two documents that read each other cannot block.
- TeX records the folder it ran in with links resolved (`/private/var` for `/var`, the CloudStorage path for `~/Dropbox`). `synctex view` is therefore asked with a path relative to that folder, and `toSource` translates the answer back to the spelling the editor uses.
- A page asks for a build each time it loads and each time the window gets the focus. That is a 70 ms no-op unless a file of the paper changed on disk; then it is a real TeX run, which looked like "a click rebuilt the PDF" to the owner while another program was editing the paper (2026-11-28). The build result now names the changed files (`changed`, from latexmk's `changed_user` list) and the badge shows them.
- TeX wraps log lines at 79 characters; builds run with `max_print_line=10000` so that `file:line: message` stays on one line.
- A server started from Finder (`Txted.app`) has a bare `PATH`: `latex.js` also searches the usual TeX folders.
- pdf.js 6: a document is released with `doc.loadingTask.destroy()`, not `doc.destroy()`; `page.render` takes `{canvas, viewport}`.
- pdf.js 6 viewports only have `convertToViewportPoint` and `convertToPdfPoint`; the `convertToViewportRectangle` of older versions is gone. Read `node_modules/pdfjs-dist/types/` before using a pdf.js function: this is the third one that differed from older documentation.
- Notes: the open file's comments come from the editor and their lines are mapped to the saved text (`lineMap`), so a place looked up once stays valid while typing. A redraw is skipped when the notes would be the same (`sameNotes`), and at most one happens per frame.
- Notes after a build: every line is located again (60 lines take 0.3 s on a 98-page paper), and meanwhile the notes stay at their places in the previous PDF (`placedNotes`). Forgetting the places at once made the notes vanish for 0.2 s at every save, the pages jump to full width and back, and the pane scroll. `papernotes.js` sends one places request at a time: the server starts a process per line, and a second request for the same lines would double that.
- When the notes column appears or goes, the pages change size: `pdfnotes.js` keeps the reading place the way zoom does. Zoom scales the page, not the column.
- A click on a PDF link must not reach the pane's click handler (which goes to the source) and must not take the focus from the editor: `pdflinks.js` stops the click and prevents the default of `mousedown`.
- pdf.js is imported from `pdfjs-dist/legacy/build/` (library and worker). The standard build calls `Map.prototype.getOrInsertComputed`, which Safari 18.5 lacks: the preview failed there with "getOrInsertComputed is not a function" (found by the owner, 2026-11-28). The legacy build carries its own polyfills.
- A preview that follows the disk must not be scrolled by typing or by a save: `preview.js` skips `cursorMoved()` after a refresh for it, and `texview.js` scrolls after a build only for the first PDF.
- The mark of the cursor's line in the PDF is asked for at once when the cursor moves after a pause, and once more when it stops if it kept moving (`reveal` in `texview.js`). A fixed 120 ms wait before every lookup made the mark trail each click by 150 ms; it now takes about 30 ms.
- A `synctex` lookup that ran out of time is not remembered (`places` in `latex.js`); "this line is not in the PDF" is, until the next build.
- `synctex view` answers with one box per piece of the source line it found, and the first may be a part of the typeset line: for `q_t = \frac{..}{..}, \qquad r = \frac{..}{..}` in a displayed formula it was the left fraction alone, then the line. `typesetLines` in `src/text/synctex.js` joins the boxes of one typeset line (same page, sharing more than half the height of the smaller one); the next typeset line of a long source line stays out. Before 2026-12-11 the mark of the cursor's line, and the band of a note, covered the left fraction only (owner: "only highlighted the left equations").
- TeX records what it typesets under the line of the source it is reading at that moment, and it typesets the text of `\cmt{...}{...}` when it has read both arguments: all the text of a comment that runs over several lines is recorded under the line the comment ends on, and the lines before it are in no record. Asked for such a line, `synctex view` answers with the nearest line it knows, which may be the paragraph before. `places` in `server/latex.js` therefore asks for the last line of the comment (`commentSpans` in `server/texpaper.js`, from the files on disk, per build), for the notes and for the cursor. A comment typed since the build is plain text in the PDF: each of its lines is looked up as itself. synctex lists the typeset lines of a paragraph in no order; a stretch is sorted down the page. Before 2026-12-11 the note of a comment on a four-line paragraph sat beside the paragraph before once built, and its band covered one typeset line (owner: "why only the first line is highlighted?"). While a build fails, the PDF on screen is older than the files: a comment saved since is looked up as if built, and its band covers the last of its lines only, until a build succeeds. Checks: `pdf-note-span`.
- The PDF on screen was built from the text saved when its build was asked for (`built` in `src/ui/texview.js`), which is not always the saved text of now: between a save and the new PDF, and while a build fails, it is older. Lines are mapped against `built`. When the new PDF arrives, the notes of the open file are carried over under the numbers their lines have in the new text (`carriedPlaces` in `src/text/notelayout.js`). Before 2026-12-13 a save that added a line above the comments, as the definition of the comment macro does, put the notes one line off during the build and made them vanish for a moment after it. Check: `pdf-notes` ("while the PDF is rebuilt the notes stay").
- `lineMap` (`src/text/textdiff.js`) compares the lines from the first to the last difference (Myers, at most 200 lines added and removed; beyond that the part counts as one replacement). Before 2026-12-13 it took every edit for one replacement: with a line added at the top and a comment far below, every line between was looked up one line off. It splits only the changed part into lines, so its cost follows the edit: 0.5 to 1.3 ms on 10000 lines in Node, as before.
- `synctex edit` may answer with a file that is not of the paper: a generated one (`main.bbl`, `main.toc`), or one of the TeX installation. With LuaLaTeX, every point of the first page of the owner's 40-page Pandoc paper came back as `pgflibraryfadings.code.tex`, line 17; with XeLaTeX the same page gave the paper's own lines. `toSource` answers null for both kinds (a file counts as the paper's when the paper names it or when it is under the main file's folder), so such a click does nothing. Before 2026-12-05 the tab opened the package file and then failed to build it. Tests: `a place in the PDF that comes from a file outside the paper leads nowhere` in `test/latex.test.js`.

### Look

- A collapsed note beside the PDF is cut with a line clamp (two whole lines, an ellipsis). A fixed height showed the top half of a third line: found in the first screenshot of the README.
- The comment parser does not know TeX's `%`: `\cmt{text}{comment}` written inside a `%` line of a preamble is listed as a comment. The sample's preamble words it differently.
- A contrast check in the browser scripts found comment chips at 3.6:1 in the light theme (amber on pale amber); chip text is now mostly the text color. Worth re-running when colors change.
- The panel's resizer comes after the panel in the page and is placed before it with `order`, so that `#panel[hidden] + .resizer` can hide it without `:has()`.
- Colors and backgrounds now fade over 0.12 s (buttons, notes, the marker of the cursor's block). A script that reads a computed color right after switching the theme reads a value in between: wait first. With "reduce motion" set in the system, nothing fades.

### macOS

- `activate` before `choose file name` in the save-panel script cost 2 s and did not bring the panel forward. Measured with a window-list poller: 2.4 s with, 0.4 s without.
- In AppleScript, `display alert ... message` makes `message` unusable as a variable name.
- A process started by a Finder-launched app blocks in `read()` on files under `~/Library/CloudStorage` until the user answers the macOS access prompt.

### Installing and packaging

- `npm install -g <git url>` does not work (npm 11.11): npm runs the inner install with the global flag, the build tool is not installed, and `prepare` fails with `esbuild: command not found`. Do not advertise it. What works, both checked: clone, `npm ci`, `npm link`; or `npm pack`, then `npm install -g txted-<version>.tgz`, which installs one package and downloads nothing.
- `npm link` runs `prepare` as well, so the README install builds `dist/` and `Txted.app` twice; harmless, a few seconds. `npm pack` runs it too: in a clone, it points the app at the clone, not at the copy that `npm install -g` of the tarball installs.
- In an installed copy the file dates come from unpacking, so `src/` can look newer than `dist/`. The "run npm run build" warning is therefore given only where `node_modules/` exists.
- Checking a release by hand: copy what git would publish (`git ls-files -co --exclude-standard`) to a temp folder, then `npm ci && npm test` there, on macOS and in `docker run --user node node:22-slim`. As root, permission tests would not mean anything.
- `pdfjs-dist` declares Node `>=22.13`, and `engine-strict` applies to dependencies too: hence `engines.node` here. It also brings an optional native package (`@napi-rs/canvas`, about 28 MB) that the build never uses.

### Tests, browser checks and measuring

- `measure.mjs` depends on what else the machine is doing: the same code gave 4 ms and 11 ms per keystroke an hour apart (2026-12-01). To judge a change, alternate runs with and without it (`git stash`, build, measure, `git stash pop`, build, measure), twice each.
- `t.after` hooks run after the temp directory of `tempDir(t)` is gone; do not touch its files there.
- Browser automation scrolls an element into view before clicking it; a check that reads a scroll position must not click something far away first.
- The browser scripts act faster than a person: a click right after another races with the reveal of the first. Wait before the next step.
- A probe at a fixed height of the PDF pane can land in the gap between two pages and report a blank page that is not there. It did, for a whole round of measurements.
- Measured and left alone (2026-11-29, WebKit 18.5): page load (editor ready 52 ms after navigation, although `app.js` is 3 MB and not cached: minifying would gain nothing); typing in a LaTeX file with 110 notes, the Comments panel and the outline open (2 to 3 ms per keystroke); the server finding the main document on every request (4 ms for a paper of 207 files); scrolling and zooming the PDF. Cancelling pdf.js drawings of pages that were scrolled past was tried and removed: no measurable gain, a page draws in 16 to 30 ms.
- Each browser check starts a server of its own, with a state folder of its own, and stops it however the script ends (`checks/browser/lib.mjs`). Before that, a script that died left its server running and the next run was served by it: three runs "of the new code" tested the old one.
- In a headless WebKit the browser's own context menu stays open after a right-click that the page does not take, and swallows the next right-click. `suite/right-click.mjs` does those steps last.
- A check that asks "which block is at this height?" breaks when the edge between two blocks sits on that height. Measure the same block again instead (`suite/long-document.mjs`).
- Playwright sends the letter as written: `Control+Shift+s` arrives with a lower-case `s` and Shift held, which no keyboard produces. On a Mac CodeMirror looks at the key code and it works; on Linux it sees `Ctrl-s` and saves. Write `${MOD}+Shift+S`.
- A test hook added with `t.after` after `tempDir(t)` runs when the temp folder is already gone. One such hook was to stop a server: `txted --stop` found no record, and every `npm test` left a server running (sixty were alive on the owner's machine, the oldest for sixteen hours). The tests now stop servers first (`stopBeforeCleanup`), and a server that finds its record gone stops by itself within 15 s (`stopWhenOrphaned` in `server/start.js`).
- A file made read-only does not stop root from writing to it: the test of a failed save skips itself as root, as in most containers.
- A limit in milliseconds or in pixels that holds on one machine fails on another (a container is slower, its fonts differ). Checks judge what txted decides (was the lookup asked at once?), with loose limits only against a collapse.
- Never start `/Applications/Safari.app` itself from a script: it opens on the screen of whoever is at the machine. WebKit through Playwright is the stand-in.

## Known limits, left as they are

- The parser accepts comments with an empty text or empty comment written by hand; the editor never writes them.
- In LaTeX, a selection that ends inside a command name, inside `\(...\)`, or inside an environment still produces a file that does not compile.
- The access token is created once per state folder and never rotated.
- Snapshot files are created with default permissions; they are protected by the folder (`0700`), not individually.
- The 50 MB request limit (413) and the display helpers in `panels.js` have no test.
- A parsed comment calls its text `text` and its comment `body`; `txted comments` prints the latter as `comment`.
- Markdown preview: no footnotes; a comment whose text spans several blocks is highlighted only in its first block; a comment inside an image description shows no note; a link to a heading of the same document (`#section`) goes nowhere.
- Markdown preview: a huge table or a huge unbroken paragraph is one block and costs a third to two thirds of a second per redraw. Rows as blocks, with column widths taken from the source, would fix tables.
- The browser's find does not see preview blocks that are not drawn.
- The paper-wide comment list is fetched when the panel opens and when the window gets the focus, not while typing; comments of other files cannot be removed from the list, only opened.
- A draft is stored about a second after typing stops, when a file is left through txted, and when the page is hidden or closed. For a document above 60 kB the last can still be cut short in Safari; the browser's "leave?" question is then the safeguard.
- LaTeX preview: no text layer (no selecting or searching in the PDF); jumps and notes are exact to the line; errors are listed in the pane but not marked in the editor's gutter; `\import` and `\subimport` are not followed when looking for the main file; warnings (undefined references) are not shown; `\externaldocument` is followed only to a main file in the same folder, not `\externaldocument{../other/main}`.
- Notes: many comments on neighbouring lines push each other down the column, away from their lines; a comment in a file with unsaved work elsewhere is placed by its draft line, which may differ from the built one; a note of another file cannot be edited in place, it opens that file.
- LaTeX preview: line numbers are corrected for unsaved edits in the open file only (`lineMap`), not in other files of the project that have a draft.

## Ideas for later

- LaTeX: instant typeset preview of the formula under the cursor with KaTeX, using the macros of the preamble (the PDF only follows saves).
- LaTeX: compile while typing, from a shadow copy of the changed file; error marks in the editor gutter; a text layer in the PDF.
- `server/latex.js` (243 lines) holds builds and lookups; the lookups (`places`, `toSource`) are the part to move out.
- `src/ui/sidebar.js` is at 208 lines since the paper-wide outline; the file tree is the part to move out. In `src/logic/disk.js`, `saveAs` is.
- `txted comments <file>` lists one file; a whole-paper listing for agents would reuse `server/texpaper.js`.
- Commenting from the rendered side: select text in the preview, press the comment key.
- `.desktop` launcher for Linux.
- One-line install: a workflow that attaches the `npm pack` tarball to a GitHub release, so that `npm install -g <tarball url>` works with no build on the user's side.
- Vim keys, quick-open for multi-file papers.
- A "Keys" entry in the side panel listing the shortcuts: several features have no button (see the table in `README.md`).
- A link to a heading by the name Pandoc or GitHub generates for it (`#the-title`): only names written in the document (`{#id}`) are followed now.
- More of Pandoc's Markdown in the preview: citations with the bibliography, footnotes, numbers and cross-references for formulas and theorems, attributes on pictures (`{width=50%}`).
- The browser checks in the GitHub workflow, at least in Chromium.
- A folder browser inside the page for Save as, if the system panel's focus behaviour turns out to be annoying.
