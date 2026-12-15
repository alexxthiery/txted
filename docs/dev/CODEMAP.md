# Code map

## Tree

```
bin/txted.js            CLI: open files, --foreground, --status, --stop, comments <file>
server/                 the local server; Node built-ins only
  server.js             request handler: routes, access control, static files
  start.js              listen on a port; server.json (port, pid, token); server.lock (one server per home); stops when its record is gone
  config.js             settings: defaults, validation, load, save
  files.js              read/write documents: encoding, line endings, conflict check
  history.js            version snapshots
  drafts.js             unsaved text kept per document
  dirs.js               folder listing for the file explorer
  viewfile.js           a local file shown as it is in a browser tab: which type it is served as, what is refused
  routes.js             what each API route does
  picker.js             system "Save as" dialog (macOS)
  texroot.js            which file is the main LaTeX document of a file; what that document includes, and which documents it reads labels from
  texpaper.js           a LaTeX paper as a whole: comments and structure of every file, drafts included (Comments and Outline panels); the comment syntax of the paper; the commands it defines; the lines of its comments that run over several
  latex.js              LaTeX builds (latexmk) into <home>/build/, their errors, source <-> PDF lookups (synctex)
  errors.js             InvalidInput (400) and ConflictError (409)
  log.js                JSON-lines logger
src/                    the browser page, bundled by esbuild into dist/; one folder per layer
  main.js               page entry: builds editor, toolbar, panels and wires them
  text/                 plain text in, plain data out; no editor, no page (the server and the CLI import these)
    comments.js         parse, list, format, validate comments (shared with the CLI)
    filesyntax.js       which comment syntax a file uses: its syntax line, the default, that of its paper, or the setting; adding, removing, rewriting
    commentmacro.js     the line by which a LaTeX file defines its comment macro: when it is needed, where it goes, removing, rewriting
    filetypes.js        file extension -> file type (shared with the CLI)
    textdiff.js         smallest replacement between two texts; where the lines of one are in the other
    locate.js           rendered block <-> source line, which blocks to redraw, placeholder height
    mdmath.js           $...$, $$...$$ and \begin{align} ... rules for markdown-it
    mdattrs.js          Pandoc's attribute lists: {#id .class key="value"}
    mdpandoc.js         what Pandoc's Markdown adds, for markdown-it: fenced divs, heading attributes, spans, dashes, raw TeX lines
    frontmatter.js      the header of settings of a Markdown file (YAML front matter): where it ends, its title, author, date
    mdpreview.js        Markdown text -> blocks {from, to, key, part, html}; html made on demand; where an identifier is; one block drawn by itself with places of its source marked
    mdselect.js         which source text a selection in the Markdown preview stands for: places asked about, drawn text, the range, checked by a trial comment
    outline.js          headings of a Markdown or LaTeX document; the outline of a paper made of several files
    paths.js            path comparisons, sort orders and relative dates for the file tree
    links.js            where a link or a picture address written in a document leads
    texproject.js       \input/\include/\externaldocument of a LaTeX text, "% !TEX" lines, the engine a text is written for, the commands it defines, TeX code that colors comments
    texlog.js           errors in a TeX log; the changed files that made latexmk build
    synctex.js          answers of the synctex command
    notelayout.js       which comments to show as notes beside a PDF and where, how notes stack, whether a redraw is needed
  state/                CodeMirror state: runs in Node
    decorations.js      commentField = parsed comments + how they are drawn
    edits.js            which text a command targets, the change to make
  logic/                decisions that need the server or the user; all I/O is passed in
    disk.js             save, save as, reload, conflict with the file on disk; I/O injected
    unsaved.js          drafts: keep unsaved text on the server, offer it back, discard into history
    api.js              fetch wrapper for the server's JSON API
  ui/                   what needs a browser: DOM wiring, drawing
    editor.js           the source editor: CodeMirror set up for the file type and the theme
    toolbar.js          toolbar groups and buttons; the file's name and saved state
    browserio.js        what the page logic needs from outside the editor, as the browser provides it
    commands.js         user actions: popup, hints, keys, right-click (calls edits.js)
    popup.js            comment box (plain DOM)
    banners.js          messages under the toolbar
    panels.js           side panel: comment list (the whole paper for LaTeX), history
    settings.js         side panel: settings form
    preview.js          preview pane: layouts, divider, redraw timing, jumps; talks to a previewer
    mdview.js           Markdown previewer: draws the blocks near the visible area, keeps what is being read in place meanwhile
    mdclick.js          where in a block's source a click on its drawing leads: the clicked word or formula
    mdselection.js      the drawn text of a block counted in its elements: where a point of a selection is in it, which part of the page a stretch of it is
    followlink.js       follows the links clicked in a rendered document: new tab, another document, or a local file
    texview.js          LaTeX previewer: asks for builds, lists errors, lookups through the server
    pdfpages.js         the pages of a PDF drawn with pdf.js: which are drawn, a mark, the point under a click, following links
    pdfzoom.js          zoom of the PDF pane: its control, pinch and Cmd-scroll, remembered in the browser
    pdflinks.js         the links of a PDF page as clickable areas; where a link inside the document leads
    pdfnotes.js         the notes beside the pages: one per comment, level with its line, and a band over each line of its text
    papernotes.js       which notes to show and when: asks the server for the paper's comments and for the place of each line
    sidebar.js          left sidebar: outline (the whole paper for LaTeX) and file tree
    resize.js           draggable edges: pure width rule, drag handling, remembered panel widths
    theme.js            light / dark: pure choice rule, the switch
    editortheme.js      the source editor's syntax colors in each theme, and its other colors in the dark one
    dom.js              element helper
  styles/               the stylesheet in parts: theme (variables), toolbar, layout, editor, panels, markdown, pdf
public/index.html       page skeleton
test/*.test.js          unit tests, named after the module they cover (node --test)
test/helpers.js         temp dirs, editor state from marked text, stand-in view
checks/browser/         checks of the page in real browser engines (Playwright, installed separately); see its README
macos/make-app.sh       builds Txted.app for Finder "Open With"
macos/on-install.sh     run by `npm ci` (the prepare script): make-app.sh on macOS, in a git clone only
docs/                   manual.md (user reference), comment-format.md (grammar), dev/ (this file, notes), plans/
docs/sample/            a short made-up paper in Markdown and LaTeX, with comments: to try txted, and what the pictures show
docs/images/            the pictures of the README, written by checks/browser/screenshots.mjs
dist/                   build output, not tracked; built by `npm ci` (the prepare script)
package.json            packages (all build-time), scripts, `files` = what an installed copy holds
package-lock.json       exact versions and checksums; `npm ci` installs exactly these
.npmrc                  engine-strict: npm refuses an unsupported Node
.github/                workflows/check.yml: clean install, build, tests on macOS and Linux; the form for reports
LICENSE                 MIT
```

## Layers

The folder a file is in says what it may use; `test/layers.test.js` fails when a file imports from a layer above its own.

| Layer | Folder | May use | Checked by |
|---|---|---|---|
| Text | `src/text/` | nothing but itself (markdown-it and KaTeX run in Node) | unit tests |
| Editor state | `src/state/` | text; CodeMirror state | unit tests in plain Node |
| Page logic | `src/logic/` | text, state; everything outside the editor is passed in (`io`) | unit tests with stand-ins |
| Page | `src/ui/`, `src/main.js` | all of the above; a browser | `checks/browser/`; the pure rules exported by `preview.js`, `resize.js` and `theme.js` also have unit tests |
| Server | `server/` | Node, and `src/text/`; `latex.js` also TeX, through an injected process runner | unit tests over real HTTP on a free port; one test runs the real TeX tools and skips without them |
| CLI | `bin/txted.js` | Node, the server, `src/text/` | `test/cli.test.js` runs it as a subprocess in a temp state folder |

Put new logic in the lowest layer that can hold it: that is what makes it testable.

## Entry points

| Entry | Path |
|---|---|
| Command line | `bin/txted.js` |
| Server start | `startServer` in `server/start.js`, called by `txted --foreground` |
| Browser page | `src/main.js`, bundled to `dist/app.js`, loaded by `public/index.html` |

## Data flow

1. `txted file.md` resolves the path, starts the server if none answers, and opens `/open?path=...&token=...`.
2. `/open` sets the access cookie and redirects to `/?path=...`; the page loads `/api/config` and `/api/file`.
3. `commentField` parses the document on every change and provides decorations; commands and panels read it.
4. Save sends `PUT /api/file` with the modification time the page last saw; the server checks it, snapshots what the file holds and the new text, then writes.
5. The page polls `/api/stat` every second and reloads or warns when the file changed on disk.

## API

| Route | Purpose |
|---|---|
| `GET /open?path&token` | exchange token for cookie, redirect to the editor |
| `GET /api/health` | liveness and pid (no cookie needed) |
| every route | refused when the browser marks the request as coming from another page (`Origin`, `Sec-Fetch-Site`) or the `Host` is foreign |
| `GET /api/file?path` | document text, line ending, mtime, its draft if any, and for a file of a LaTeX paper the comment syntax of the paper and the commands its other files define; snapshots the disk state |
| `PUT /api/file?path` | save; 409 if the file changed on disk; removes the draft; bodies must be `application/json` |
| `GET /api/stat?path` | mtime only |
| `POST /api/choose-save-path` | open the system save dialog, return the chosen path |
| `GET`, `PUT /api/config` | read (with the defaults), validate and save settings |
| `GET /api/history?path`, `GET /api/history/item?path&id` | list and read snapshots |
| `PUT /api/draft?path`, `DELETE /api/draft?path[&discard=1]` | keep or remove the unsaved text of a document; with `discard` it goes to history first |
| `GET /api/view?path` | a local file as it is, for a browser tab or a picture in the preview: pictures and PDFs with their type, other text as `text/plain`; a refusal is a sentence in plain text (404), not JSON |
| `GET /api/dir?path` | sub-folders and documents of a folder, with modification times and a flag on files that have a draft |
| `POST /api/latex/build?path&fresh` | build the main document of a LaTeX file from the files on disk: `{root, ok, errors, changed, pdf, ms, problem?}`; `pdf` is the version of the PDF now available, `changed` the source files whose change caused the build; with `fresh=1` the build files of the document are removed first (the Rebuild button) |
| `GET /api/latex/pdf?path` | the built PDF (bytes, not JSON) |
| `GET /api/latex/to-pdf?path&line` | where a source line is in the PDF: `{place: {page, x, y, width, height} or null}`, in PDF points from the top left |
| `GET /api/latex/outline?path` | structure of every file of the paper: `{root, files: [{path, name, draft, headings, includes: [{path, line}]}]}`; the page puts it in reading order (`paperOutline`) |
| `GET /api/latex/comments?path` | comments of every file of the paper, in reading order: `{root, files: [{path, name, draft, comments, problem?}]}`; unsaved drafts are read instead of the file |
| `POST /api/latex/places?path` | where many source lines are in the PDF, in one request: body `{lines: [{file, line, to?}]}`, reply `{places: [place or null]}`; with `to`, the lines of a comment, whose place also has `lines`, every typeset line of them; looked up once per build, 8 at a time |
| `GET /api/latex/to-source?path&page&x&y` | which source line a place in the PDF comes from: `{source: {file, line} or null}` |

## Adding a preview for another file type

The preview pane (`src/ui/preview.js`) knows nothing about Markdown. It drives a previewer, an object with six functions:

| Function | Purpose |
|---|---|
| `update(text)` | redraw for this document text |
| `positionAt(event)` | `{line, column}` in the source for a click, or null |
| `commentAt(event)` | index of the comment clicked, or null |
| `commentsChanged()` (optional) | the comments of the open file changed; for a previewer that draws them itself |
| `reveal(line)` | mark the part for a source line and bring it into view |
| `topLine()` | source line shown at the top of the pane, or null |
| `scrollToLine(line)` | put the part for a source line at the top of the pane |

`src/ui/mdview.js` is the Markdown one; `src/ui/texview.js` is the LaTeX one.
The LaTeX one differs in two ways that `preview.js` allows for: it sets `followsDisk` (it shows the saved files, so typing neither redraws nor scrolls it; `changedOnDisk()` then `update()` rebuild it), and its `positionAt` returns a promise whose answer may name another file (`{file, line, column}`).
To add another, write a module with the same six functions and register it under its file type in `previewers` in `src/main.js`; the layout buttons then appear for that type.
Keep its logic in pure modules as `mdpreview.js` and `locate.js` do, so that only the drawing needs a browser.

## Patterns

- Pure core, thin shells: decisions are plain functions with tests; DOM and HTTP code only calls them.
- Single source of truth: settings validated in `server/config.js`; document parsed in `src/state/decorations.js`.
- Round-trip guarantee: a comment is written only if `parseComments(formatComment(...))` returns it unchanged.
- State on disk lives under `~/.txted/` (`TXTED_HOME`): `config.json`, `server.json`, `server.lock`, `server.log`, `history/`, `drafts/`, `build/` (one folder of LaTeX build files per main document).
- View preferences live in the browser's `localStorage` (`txted.layout`, `txted.split`, `txted.sidebar`, `txted.sidebar.width`, `txted.files`, `txted.panel`, `txted.panel.width`, `txted.theme`, `txted.pdf.zoom`, `txted.pdf.notes`): they are per browser, not settings.

## Dependencies

| Package | Use |
|---|---|
| `codemirror`, `@codemirror/*` | editor, Markdown mode, legacy `stex` mode for LaTeX |
| `markdown-it` | Markdown parser for the preview |
| `katex` | math typesetting for the preview; its fonts are inlined into `dist/app.css` |
| `@lezer/highlight` | names of syntax elements, for the dark editor colors; already required by CodeMirror |
| `pdfjs-dist` | draws the PDF in the LaTeX preview; its worker is built to `dist/pdf.worker.js` |
| `esbuild` | bundles `src/` into `dist/` |

`checks/browser/` has a package file of its own (Playwright); the root install never touches it.

All of them are `devDependencies`: the running program needs Node only.
The table for users, with licenses, is in `README.md`; `test/dependencies.test.js` keeps it, `package.json`, the lock file and the imports in step.
