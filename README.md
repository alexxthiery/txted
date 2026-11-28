# txted

A small, fast editor for Markdown and LaTeX source, built around one feature: select text, attach a comment to it, and keep that comment in the file where an AI agent can find it.

It runs as a tab in your browser, served by a small local program.
Nothing leaves your machine.

```markdown
The estimator is {{ asymptotically unbiased [[needs a proof or a citation]] }} under the null.
```

```latex
The estimator is \cmt{asymptotically unbiased}{needs a proof or a citation} under $H_0$.
```

In the editor the delimiters are hidden: the text is highlighted and the comment shows as a chip after it.

## Install

Requires Node 22 or later.

```bash
cd txteditor
npm install        # CodeMirror and the bundler
npm run build      # writes dist/app.js
npm link           # puts the "txted" command on your PATH
```

On macOS, to open files from Finder (right-click > Open With > Txted):

```bash
macos/make-app.sh  # builds ~/Applications/Txted.app
```

The first time a file is opened this way, macOS may ask whether Txted may access the folder (for example Dropbox); allow it.
Rebuild the app after moving the project folder or changing the Node installation.

## Use

```bash
txted paper.md            # opens the file in a browser tab
txted intro.tex notes.md  # one tab per file
```

The first call starts a local server in the background; later calls reuse it.
A file that does not exist yet is created on the first save.

| Action | How |
|---|---|
| Comment on the selection | `Cmd-K`, right-click on the selection, or the Comment button |
| Comment on the word under the cursor | `Cmd-K` with nothing selected |
| Add the comment, or cancel | `Enter` or the Add button; `Esc` or the Cancel button |
| New line inside a comment | `Shift-Enter` |
| Edit a comment | click its chip, or `Cmd-K` with the cursor in or right next to it |
| Remove a comment, keep the text | `Cmd-Shift-K` with the cursor in or right next to it, or the box's Remove button |
| Show the exact file text | `Cmd-Shift-E`, or the Raw button |
| Save | `Cmd-S`, or the Save button |
| Save as another file | `Cmd-Shift-S`, or the Save as button |
| Undo, redo | `Cmd-Z`, `Cmd-Shift-Z` |
| Find and replace | `Cmd-F` |

On Linux use `Ctrl` instead of `Cmd`.
Windows is not supported.
Each comment action is one undo step.
Moving the cursor into a comment shows it raw, so you always see the characters you edit.

The toolbar opens three side panels:

- **Comments**: every comment in the file; click to jump, `x` to remove.
- **History**: earlier versions of the file; click one to load it as an unsaved change.
- **Settings**: comment delimiters per file type and the comment color.

## Comments and agents

Comments are plain text in the file, so any tool can read them.
The full format, with its rules and limits, is in [docs/comment-format.md](docs/comment-format.md).

Two ways to hand comments to an agent:

1. Point the agent at the file and at `docs/comment-format.md`.
2. Give it structured output, independent of the syntax in use:

   ```bash
   txted comments paper.tex
   ```

   prints each comment as JSON with its line, commented text and comment.

For LaTeX, add this line to the preamble so the file compiles with comments in place (it prints the text and drops the comment):

```latex
\newcommand{\cmt}[2]{#1}
```

## Saving and versions

- Nothing is written until you save: edits and comments stay in the tab, and the toolbar shows "Modified".
- `Cmd-S` writes the file in place, keeping its line endings.
- Save as opens the system save dialog on macOS, where you browse to a folder and name the file; the text is written there and the tab continues in the new file.
  The original file keeps what it had on disk; an existing target is replaced only after you confirm, and its old content goes to the history.
  On other systems, or when the server was started with `TXTED_NO_DIALOG=1`, Save as asks for a file name (same folder) or a full path in a text prompt.
- Every saved state, and every state found on disk when a file is opened or reloaded, is copied to `~/.txted/history/` before anything is overwritten.
  Nothing there is deleted automatically.
- When another program changes the file (an agent, git, another editor), the tab reloads it if you have no unsaved edits; undo brings your previous text back.
  With unsaved edits you get a choice: reload from disk or keep your version.
- A save is refused if the file changed on disk since it was loaded, until you choose.

## Settings

The Settings panel covers the delimiters and the comment color.
Everything is stored in `~/.txted/config.json`, which you can also edit by hand; shortcuts are set there under `keys`.
An invalid config is never ignored: txted refuses to start and names the setting to fix.
Changing delimiters does not convert comments already written in your files.

## Troubleshooting

| Symptom | What to do |
|---|---|
| Something looks wrong | `txted --status` shows whether the server runs and where config, log and history are |
| Need to see what the server does | `txted --stop`, then `txted --foreground` to run it in the terminal; start it with `TXTED_DEBUG=1` to log every request |
| "another txted server is starting or running" but none is | delete `~/.txted/server.lock` |
| Red banner "cannot reach the txted server" | Run `txted <file>` again; the open tab reconnects and unsaved text is kept |
| A comment is not highlighted | `txted comments <file>` shows what the parser finds; compare with `docs/comment-format.md` |
| Error "browser bundle missing" | `npm install && npm run build` in the project folder |
| Config error at start | Fix the named setting in `~/.txted/config.json`, or move the file away to return to defaults |

The log is `~/.txted/server.log`, one JSON object per line; it records events and paths, never file contents.
The folder `~/.txted/` is readable by you only, since the history holds copies of your documents.
In the browser console, `window.txted` gives access to the editor (`view`), the parsed comments (`comments()`) and the config (`config()`).
Set `TXTED_HOME` to use a different state folder, for experiments or tests.

## Development

```bash
npm run dev    # rebuild the bundle on every change
npm test       # unit tests (Node's test runner, no extra dependency)
npm run check  # build, then test
```

The code map is in [docs/dev/CODEMAP.md](docs/dev/CODEMAP.md); conventions for contributors and coding agents are in [AGENTS.md](AGENTS.md).
The server is plain Node with no dependencies; the page is CodeMirror 6 bundled by esbuild.
When the code is newer than the running server, the next `txted <file>` restarts it.

## Limits

- No rendering of Markdown or LaTeX yet.
- Comments cannot be nested or overlap.
- One file per tab; no file browser.
- Light theme only.
