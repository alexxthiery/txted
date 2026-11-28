# Code map

## Tree

```
bin/txted.js          CLI: open files, --foreground, --status, --stop, comments <file>
server/               Node built-ins only
  server.js           request handler: routes, access control, static files
  start.js            listen on a port; server.json (port, pid, token); server.lock (one server per home)
  config.js           settings: defaults, validation, load, save
  files.js            read/write documents: encoding, line endings, conflict check
  history.js          version snapshots
  picker.js           system "Save as" dialog (macOS)
  errors.js           InvalidInput (400) and ConflictError (409)
  log.js              JSON-lines logger
src/                  browser page, bundled by esbuild into dist/
  comments.js         pure: parse, list, format, validate comments (shared with the CLI)
  filetypes.js        pure: file extension -> file type (shared with the CLI)
  textdiff.js         pure: smallest replacement between two texts
  decorations.js      editor state: commentField = parsed comments + how they are drawn
  edits.js            editor state: which text a command targets, the change to make
  disk.js             save, save as, reload, conflict with the file on disk; I/O injected
  api.js              fetch wrapper for the server's JSON API
  commands.js         user actions: popup, hints, keys, right-click (calls edits.js)
  popup.js            comment box (plain DOM)
  banners.js          messages under the toolbar
  panels.js           side panel: comment list, history
  settings.js         side panel: settings form
  dom.js              element helper
  main.js             page entry: builds editor, toolbar, panels and wires them
  style.css           all styling; colors and fonts are CSS variables
public/index.html     page skeleton
test/*.test.js        unit tests, named after the module they cover (node --test)
test/helpers.js       temp dirs, editor state from marked text, stand-in view
macos/make-app.sh     builds Txted.app for Finder "Open With"
docs/                 comment-format.md (grammar), dev/ (this file, notes), plans/
dist/                 build output, not tracked
```

## Layers

| Layer | Files | Needs | Tested by |
|---|---|---|---|
| Pure text | `src/comments.js`, `filetypes.js`, `textdiff.js` | nothing | unit tests |
| Editor state | `src/decorations.js`, `edits.js` | CodeMirror state, no DOM | unit tests in plain Node |
| Page logic | `src/disk.js`, `api.js` | editor state plus injected I/O (`io`, `fetch`) | unit tests with stand-ins |
| Page shell | `src/commands.js`, `popup.js`, `banners.js`, `panels.js`, `settings.js`, `dom.js`, `main.js` | a browser | manual or scripted browser checks; no suite in the repository |
| Server | `server/*.js` | Node | unit tests over real HTTP on a free port |
| CLI | `bin/txted.js` | Node | `test/cli.test.js` runs it as a subprocess in a temp state folder |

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
| `GET /api/file?path` | document text, line ending, mtime; snapshots the disk state |
| `PUT /api/file?path` | save; 409 if the file changed on disk; bodies must be `application/json` |
| `GET /api/stat?path` | mtime only |
| `POST /api/choose-save-path` | open the system save dialog, return the chosen path |
| `GET`, `PUT /api/config` | read, validate and save settings |
| `GET /api/history?path`, `GET /api/history/item?path&id` | list and read snapshots |

## Patterns

- Pure core, thin shells: decisions are plain functions with tests; DOM and HTTP code only calls them.
- Single source of truth: settings validated in `config.js`; document parsed in `decorations.js`.
- Round-trip guarantee: a comment is written only if `parseComments(formatComment(...))` returns it unchanged.
- State on disk lives under `~/.txted/` (`TXTED_HOME`): `config.json`, `server.json`, `server.log`, `history/`.

## Dependencies

| Package | Use |
|---|---|
| `codemirror`, `@codemirror/*` | editor, Markdown mode, legacy `stex` mode for LaTeX |
| `esbuild` (dev) | bundles `src/` into `dist/` |
