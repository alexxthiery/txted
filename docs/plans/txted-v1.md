# txted v1: small Markdown/LaTeX editor with agent-readable comments

> Status: implemented. This is the plan as approved, kept as a record and not updated.
> Later decisions changed parts of it (comment categories were removed, Save as was added, modules were split).
> For the current state read `docs/dev/CODEMAP.md` and `docs/dev/AGENT_NOTES.md`.

## Context

Goal: a small, fast, hackable editor for Markdown and LaTeX source (no rendering yet).
Core feature: select text, press a shortcut, attach a categorised comment that lives inline in the file, so an AI agent can later find each comment and the exact text it refers to.
The project folder is empty; this is a greenfield build.

Decisions taken with the user:

| Topic | Decision |
|---|---|
| Platform | Local browser tab: CodeMirror 6 frontend + zero-dependency Node server. Shell (Tauri/Electron) deferred. |
| Markdown syntax | `{{ text [[fix: comment]] }}`, compatible with the owner's existing rewriting tool, which reads the same syntax |
| LaTeX syntax | Compile-safe macro `\cmt{text}{fix: comment}` |
| Syntax config | Per file type, editable in a settings panel |
| Colors | Categories (`fix`, `?`, `note`), tag saved in the file, color per category |
| Display | Clean view (highlight + colored chip), toggle to raw |
| Entry | Small popup at the selection |
| Versions | Automatic snapshot on every save, stored in `~/.txted/history/` |
| Files | One file per browser tab |
| Extras | Comment list panel, undo/redo, settings panel |
| Launch | `txted file` from the terminal; Finder right-click via a small `Txted.app` wrapper |

Out of scope for v1: rendering, Vim keys, dark theme, folder sidebar, converting existing comments when the syntax changes.

## Points that differ from what was shown in the questions

1. LaTeX category position.
   The preview showed `\cmt[fix]{text}{comment}`; the plan uses `\cmt{text}{fix: comment}`.
   Reason: the category is then encoded the same way in every file type (a `tag:` prefix of the comment), so a syntax is just three delimiters (`open`, `mid`, `close`) and the settings panel stays three text fields per file type.
   Preamble line becomes `\newcommand{\cmt}[2]{#1}`.
2. That tool treats every block as a rewrite instruction, including `?:` and `note:` comments.
   v1 does not change the skill; filtering by category there is a possible follow-up.
3. `txted comments <file>` is back in, although it was not ticked in the extras question.
   Reason: it is about 20 lines on top of the parser, it gives any agent (not only the one that has that tool) the comments as JSON, and it is the quickest way to debug "what does the parser see in this file".
   Easy to drop if unwanted.

## Engineering rules

| Requirement | How the plan meets it |
|---|---|
| Agent-provider agnostic | Instructions in `AGENTS.md`, plan in `docs/plans/`, notes in `docs/dev/`; no `.claude/` or other provider folder. `docs/comment-format.md` specifies the comment grammar so any agent can read or write comments; `txted comments` gives JSON without knowing the syntax. |
| Git | `git init` at step 1, `.gitignore` for `node_modules/`. One conventional commit per verified step (listed under Steps); approving this plan is the go-ahead for those commits. No attribution trailers; commit identity checked before the first commit. |
| Unit tests | Node's built-in `node --test`, no test dependency. Every non-UI module is pure or takes its directories as arguments, so tests run against temp dirs. Server tested over real HTTP on an ephemeral port. Each test states the behaviour it protects; test design follows the `unit-test-design` skill. |
| Documentation | `README.md` (install, usage, shortcuts, settings, troubleshooting), `docs/comment-format.md` (grammar + examples for agents), `AGENTS.md` (how to work on the code, commands to run), `docs/dev/CODEMAP.md`, short header comment in each module saying what it owns, JSDoc on exported functions. |
| Fail early and loud | Config validated on load and on save in one function; an invalid config stops the server with the offending key and reason, never a silent fallback to defaults. Non-UTF-8 or binary files are refused on open. Every server error returns JSON `{error}` and is logged. In the page, failed saves, failed requests and uncaught errors show in a persistent red banner. CLI exits non-zero with a message. No empty `catch`. |
| Defensive programming | Snapshot is written before the file is overwritten, so a failed write never loses text. Save is rejected (409) if the file changed on disk since it was loaded. Line endings (LF/CRLF) are detected and preserved. Selections that would break the comment syntax are rejected before insertion. Inputs to the API are checked (absolute path, expected types). Server reachable only from its own page (token cookie + `Host` check). |
| Lean, not over-engineered | Plain JavaScript ES modules, no framework, no TypeScript, no plugin system. Runtime npm dependencies: CodeMirror only. Server uses only Node built-ins. Target: each source file under about 200 lines. |
| Modular and hackable | One responsibility per file (see tree). Parser has no DOM or CodeMirror imports. File types live in one table (`src/filetypes.js`). Defaults and validation live in one file (`server/config.js`). `npm run dev` rebuilds on change. |
| Future-proof | Web frontend can later gain a render pane (markdown-it, KaTeX, PDF) or be wrapped in Tauri/Electron unchanged. Config carries a `version` field. Adding a file type or category is a config/table edit, not a code change. |
| Easy debugging | JSON-lines log at `~/.txted/server.log` (events: start, open, save, snapshot, reload, error; never file contents). `txted --foreground` runs the server in the terminal with logs on stdout; `TXTED_DEBUG=1` adds per-request lines. `txted --status` prints port, pid, config and log paths. `txted comments <file>` dumps parsed comments. Source maps in the bundle. `window.txted` exposes the editor view and parsed comments in the browser console. `TXTED_HOME` relocates `~/.txted` for experiments and tests. |

## Architecture

```
txteditor/
  bin/txted.js          CLI: open file, --foreground, --status, --stop, comments <file>
  server/server.js      http routing, auth, static files
  server/config.js      defaults, load, validate, save
  server/history.js     snapshot write, list, read
  server/files.js       read/write documents: encoding, line endings, mtime check
  server/log.js         JSON-lines logger
  src/comments.js       pure: parse, format, validate comments
  src/filetypes.js      extension -> syntax key + language mode
  src/decorations.js    CodeMirror StateField: highlights, chips, raw/clean toggle
  src/popup.js          comment entry / edit popup
  src/panels.js         comment list, history list, settings
  src/api.js            fetch wrappers, error banner
  src/main.js           editor setup, toolbar, save, reload-on-change
  src/style.css
  public/index.html
  dist/app.js           esbuild bundle, tracked in git, so other machines need only Node
  test/*.test.js        comments, config, history, files, server
  macos/make-app.sh     builds Txted.app with osacompile
  AGENTS.md, README.md
  docs/comment-format.md
  docs/dev/AGENT_NOTES.md, docs/dev/CODEMAP.md
  docs/plans/txted-v1.md
```

Runtime state lives outside the synced project folder, in `~/.txted/` (or `$TXTED_HOME`): `config.json`, `server.json` (port, pid, token), `server.log`, `history/`.
`src/comments.js` and `src/filetypes.js` are shared by the browser bundle and the CLI.

### Config (`~/.txted/config.json`, defaults in code, written by the settings panel)

```json
{
  "version": 1,
  "syntax": {
    "md":  { "open": "{{ ",    "mid": " [[", "close": "]] }}", "balanced": false },
    "tex": { "open": "\\cmt{", "mid": "}{",  "close": "}",     "balanced": true }
  },
  "categories": [
    { "tag": "fix",  "color": "#e5484d" },
    { "tag": "?",    "color": "#3b82f6" },
    { "tag": "note", "color": "#d9a400" }
  ],
  "keys": { "comment": "Mod-k", "toggleRaw": "Mod-Shift-r", "removeComment": "Mod-Shift-k" }
}
```

Validation rules: delimiters non-empty; category tags unique, non-empty, without `:`; colors are hex; unknown keys rejected.
File type by extension: `.tex`, `.sty`, `.cls`, `.bib` use `tex`; everything else uses `md`.

### Comment parser (`src/comments.js`)

- One scanner for both syntaxes: find `open`, read the text field up to `mid`, read the comment field up to `close`.
- Whitespace inside delimiters is matched loosely, so hand-written `{{text [[x]]}}` also parses.
- `balanced: true` (LaTeX): delimiters only match at brace depth 0, skipping `\{` and `\}`, so `\cmt{\frac{a}{b}}{fix: ...}` works.
- `balanced: false` (Markdown): same limits as the existing rewriting tool (text cannot contain `[[` or `}}`, no nesting); if a second `open` appears before `mid`, the match restarts there.
- Category: comment starting with a known `tag:` gets that category; otherwise it is shown in neutral grey.
- `validate(text, comment, syntax)` refuses selections that would break the syntax (delimiter inside a Markdown selection, unbalanced braces in LaTeX) with a message shown in the popup.
- Returns `{from, to, textFrom, textTo, commentFrom, commentTo, line, tag, comment}` per comment.

### Editor behaviour

- CodeMirror 6 with `basicSetup` (undo/redo with Cmd+Z / Cmd+Shift+Z, search and replace), soft line wrap, Markdown mode, LaTeX mode via the `stex` legacy mode.
- Decorations come from one StateField that reparses on document change.
  Clean view: delimiters hidden, text highlighted in the category color, comment shown as a chip after it.
  When the cursor is inside a comment, or raw mode is on, the real syntax is shown with dimmed delimiters and the same colors.
- Comment shortcut or toolbar button: popup at the selection with category chips (Tab cycles), a text area (Enter saves, Shift+Enter newline, Esc cancels).
  Empty selection expands to the word under the cursor.
  Insertion is a single transaction, so one Cmd+Z undoes it.
- Clicking a chip, or pressing the shortcut inside an existing comment, opens the popup in edit mode with a Remove button (unwraps, keeps the text).
- Comment list panel (right side, collapsible): every comment with its color, quoted text and comment; click jumps to it; remove button.
- Settings panel: `open` / `mid` / `close` per file type, category tag + color picker, add/remove category; validated by the server, saved to `config.json`, applied without reload.
  Changing a syntax does not rewrite comments already in files.
- Saving: Cmd+S only (no autosave), dirty marker in the toolbar and tab title.

### Server

- Binds to `127.0.0.1` on a free port.
- Routes: `/` and static files; `GET/PUT /api/file`; `GET/PUT /api/config`; `GET /api/history` (list) and `GET /api/history/item`; `GET /api/health`.
- Snapshots: on every save (before the overwrite), and on open when the disk content differs from the last snapshot, write `history/<path-hash>/<timestamp>.<ext>`; identical content is skipped; nothing is pruned automatically.
  The history panel lists snapshots; choosing one loads it into the editor as an unsaved, undoable change.
- External changes: the page polls the file's mtime once a second while visible.
  Clean buffer: reload silently, keeping cursor and scroll.
  Dirty buffer: banner with Reload / Keep mine.
- Access: random token created at start, exchanged for an `HttpOnly; SameSite=Strict` cookie on the first URL, required on all `/api` calls; `Host` header must be `127.0.0.1:<port>`.

### Launcher

- `txted <file>`: resolve the path, reuse the running server from `server.json` if `/api/health` answers, otherwise start it detached, then open the URL with `open` (macOS) or `xdg-open` (Linux).
- `npm link` puts `txted` on the PATH.
- `macos/make-app.sh` builds `Txted.app` (AppleScript droplet via `osacompile`) that calls `txted` for each file, for Finder right-click > Open With.

## Steps

Each step ends with its check passing, then one commit.

1. Scaffold: copy this plan to `docs/plans/txted-v1.md`, `git init`, `.gitignore`, `package.json`, `AGENTS.md` stub.
   Mark `node_modules` as not synced by Dropbox before installing (extended attribute; exact name to be confirmed against Dropbox documentation), then install `codemirror`, `@codemirror/lang-markdown`, `@codemirror/language`, `@codemirror/legacy-modes`, and `esbuild` as a dev dependency.
   Check: `npx esbuild --version` runs; Dropbox does not sync `node_modules`.
   Commit: `chore: scaffold project`.
2. Parser: `src/comments.js`, `src/filetypes.js`, tests, `docs/comment-format.md`.
   Check: `node --test` passes cases for both syntaxes, nested braces, loose whitespace, untagged comments, multi-line text, rejected selections, and round trip (format then parse returns the input).
   Commit: `feat: comment parser and format spec`.
3. Server modules + CLI with a plain editor (open, edit, save, snapshot, reload on external change, `--foreground`, `--status`, `--stop`, `comments`).
   Check: tests for config validation (each invalid case names its key), history (dedupe, list order), files (CRLF preserved, binary refused, 409 on stale mtime), server (403 without cookie, wrong `Host` refused); then `txted sample.md` opens, saves, and shows an external edit.
   Commit: `feat: server, cli, basic editing`.
4. Decorations, popup, shortcuts, raw toggle.
   Check in a real browser on `sample.md` and `sample.tex`: add, edit, remove, undo; file bytes on disk match the expected syntax; `txted comments` output matches the screen.
   Commit: `feat: inline comments`.
5. Comment list panel, history panel, settings panel.
   Check: a color and a delimiter changed in settings take effect and persist; an invalid setting is refused with a visible message; restoring a snapshot works and is undoable.
   Commit: `feat: panels and settings`.
6. `Txted.app` wrapper, README, final `AGENTS.md`, `docs/dev/AGENT_NOTES.md`, `docs/dev/CODEMAP.md`.
   Check: right-click a `.md` file in Finder > Open With > Txted opens it; a fresh reader can install and use the tool from the README alone.
   Commit: `docs: readme, agent docs, macOS launcher`.

## End-to-end verification

- `node --test` for parser, config, history, files, server.
- Markdown compatibility: comment a sample file in the editor, then run the existing rewriting tool's parser on a copy in the session scratchpad and confirm the block count and contents match `txted comments`.
- LaTeX compatibility: compile a commented `sample.tex` containing `\newcommand{\cmt}[2]{#1}` and a comment wrapped around `\frac{a}{\sqrt{b}}`; the PDF must build and show only the text.
- Browser pass (real browser, not jsdom) covering: comment via shortcut and via toolbar, clean/raw toggle, edit and remove, undo/redo, save, external edit while clean and while dirty, snapshot restore, settings change, error banner when the server is stopped.
- Loud-failure check: corrupt `config.json` by hand and confirm the server refuses to start with a message naming the bad key.
- Large file check: open a file of about 1 MB and confirm typing stays responsive.
