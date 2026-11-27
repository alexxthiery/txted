# Code map

## Tree

```
bin/txted.js          CLI: open files, --foreground, --status, --stop, comments <file>
server/
  server.js           HTTP routing, access control, static files, start-up
  config.js           settings: defaults, validation, load, save
  files.js            read/write documents: encoding, line endings, conflict check
  history.js          version snapshots
  log.js              JSON-lines logger
src/
  comments.js         pure: parse, format, validate comments (shared with the CLI)
  filetypes.js        pure: file extension -> file type (shared with the CLI)
  main.js             page entry: load, save, follow disk changes, toolbar
  decorations.js      commentField: parsed comments + how they are drawn
  commands.js         add / edit / remove comment, raw toggle, key bindings
  popup.js            comment entry box (plain DOM)
  panels.js           side panel: comment list, history
  settings.js         side panel: settings form
  api.js              fetch wrapper, banners
  dom.js              element helper
  style.css           all styling; colors and fonts are CSS variables
public/index.html     page skeleton
test/*.test.js        unit tests (node --test)
macos/make-app.sh     builds Txted.app for Finder "Open With"
docs/                 comment-format.md (grammar), dev/ (this file, notes), plans/
dist/                 esbuild output, not tracked
```

## Entry points

| Entry | Path |
|---|---|
| Command line | `bin/txted.js` |
| Server start | `startServer` in `server/server.js`, called by `txted --foreground` |
| Browser page | `src/main.js`, bundled to `dist/app.js`, loaded by `public/index.html` |

## Data flow

1. `txted file.md` resolves the path, starts the server if none answers, and opens `/open?path=...&token=...`.
2. `/open` sets the access cookie and redirects to `/?path=...`; the page loads `/api/config` and `/api/file`.
3. `commentField` parses the document on every change and provides decorations; commands and panels read it.
4. `Mod-s` sends `PUT /api/file` with the modification time the page last saw; the server checks it, snapshots the new text, then writes.
5. The page polls `/api/stat` every second and reloads or warns when the file changed on disk.

## API

| Route | Purpose |
|---|---|
| `GET /open?path&token` | exchange token for cookie, redirect to the editor |
| `GET /api/health` | liveness and pid (no cookie needed) |
| `GET /api/file?path` | document text, line ending, mtime; snapshots the disk state |
| `PUT /api/file?path` | save; 409 if the file changed on disk |
| `GET /api/stat?path` | mtime only |
| `GET`, `PUT /api/config` | read, validate and save settings |
| `GET /api/history?path`, `GET /api/history/item?path&id` | list and read snapshots |

## Patterns

- Pure core, thin shells: grammar and validation are plain functions with tests; DOM and HTTP code only calls them.
- Single source of truth: settings validated in `config.js`; document parsed in `decorations.js`.
- Round-trip guarantee: a comment is written only if `parseComments(formatComment(...))` returns it unchanged.
- State on disk lives under `~/.txted/` (`TXTED_HOME`): `config.json`, `server.json`, `server.log`, `history/`.

## Dependencies

| Package | Use |
|---|---|
| `codemirror`, `@codemirror/*` | editor, Markdown mode, legacy `stex` mode for LaTeX |
| `esbuild` (dev) | bundles `src/` into `dist/` |
