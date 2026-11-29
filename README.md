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

On a Mac, from nothing to a working editor:

```bash
# 1. Node (skip if `node --version` prints 22.13 or more). With Homebrew:
brew install node

# 2. txted
git clone https://github.com/alexxthiery/txted.git
cd txted
npm ci       # installs the exact package versions of package-lock.json, then builds the page into dist/
npm link     # puts the "txted" command on your PATH

# 3. try it
txted ~/Desktop/try.md
```

A browser tab opens with the file.
Select a few words, press `Cmd-K`, type a comment, press `Enter`; `Cmd-S` saves.
The Split button shows the rendered preview beside the source.

| Needed | Notes |
|---|---|
| Node 22.13 or later | Runs the server and the command line; `npm` comes with it. Nothing else is needed to run txted. Without Homebrew, use the installer from [nodejs.org](https://nodejs.org). |
| TeX, optional | Only for the LaTeX preview: the `latexmk` and `synctex` programs. [MacTeX](https://tug.org/mactex/) has both (`brew install --cask mactex-no-gui`); with the smaller BasicTeX, add `sudo tlmgr install latexmk`. |
| A current browser | Checked in WebKit 18.5, the engine of Safari 18, and in Chromium (Chrome). Firefox should work but is not checked. |
| macOS or Linux | Daily use is on macOS. On Linux, installing, the unit tests and the page (in WebKit and Chromium, in a container) are checked; the LaTeX preview and everyday desktop use are not. The Finder launcher and the system save dialog are macOS only. Windows is not supported. |

- `npm ci` refuses to install on a Node older than 22.13, instead of failing later.
- If `npm link` answers "permission denied" (Node from the nodejs.org installer), run `sudo npm link`.
- Without `npm link`, run `node bin/txted.js <file>` from the folder.
- Nothing is installed outside the project folder except the `txted` command; your settings, drafts and history go to `~/.txted/`.

To open files from Finder (right-click > Open With > Txted):

```bash
macos/make-app.sh  # builds ~/Applications/Txted.app
```

The first time a file is opened this way, macOS may ask whether Txted may access the folder (for example Dropbox); allow it.
Rebuild the app after moving the project folder or changing the Node installation.

### Update

```bash
git pull
npm ci
```

The next `txted <file>` restarts the background server on the new code; refresh the tabs that are open.
Settings, drafts and history are kept: they live in `~/.txted/`, not in the project folder.

### Uninstall

```bash
txted --stop                # stop the background server
npm uninstall -g txted      # remove the command
```

Then delete the project folder and, if you built it, `~/Applications/Txted.app`.
`~/.txted/` holds your settings, your drafts and the history of your documents; delete it only if you want none of them.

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
| Show comments exactly as written in the file | `Cmd-Shift-E`, or the Markup button |
| Save | `Cmd-S`, or the Save button |
| Save as another file | `Cmd-Shift-S`, or the Save as button |
| Undo, redo | `Cmd-Z`, `Cmd-Shift-Z` |
| Find and replace | `Cmd-F`, or the Find button; `Cmd-G` for the next match, `Esc` to close |
| Go to a line number | `Cmd-Alt-G` |
| Select the next occurrence of the selected word, to edit all at once | `Cmd-D` |
| Move the line up or down; copy it | `Alt-Up`, `Alt-Down`; with `Shift` to copy |
| Turn lines into a comment of the language (`%` in LaTeX, `<!-- -->` in Markdown) | `Cmd-/` |
| A second cursor | `Alt`-click; `Alt`-drag selects a column |
| Fold a section, unfold it | `Cmd-Alt-[`, `Cmd-Alt-]`, or the arrow that shows beside a heading when the pointer is over the line numbers |

On Linux use `Ctrl` instead of `Cmd`.
Windows is not supported.
Each comment action is one undo step.
Moving the cursor into a comment shows it raw, so you always see the characters you edit.

## Preview (Markdown)

For Markdown files the toolbar offers three layouts: **Source**, **Split** (source left, rendered right) and **Preview**.
The choice is remembered.
In Split, drag the bar between the panes to share the width; double-click it for an even split.
A pane that was hidden opens at the place you were looking at in the other one.

- The preview follows your typing; only the paragraph or list item you edit is redrawn.
- Long documents stay fast: only the part near what you are looking at is drawn, the rest appears as you scroll. The browser's own find (`Cmd-F` in the preview) therefore only sees the drawn part; search in the source instead.
- A single very large table or unbroken paragraph is redrawn as a whole. Typing stays smooth, but the preview then waits for a pause before it catches up.
- Math between `$...$` and `$$...$$` is typeset with KaTeX.
- In Split, click anywhere in the preview to put the cursor on that word in the source. Drag to select text instead of jumping.
- In Preview, which is for reading, a click stays in the preview; it only marks the place, so the source is there when you switch back.
- Moving the cursor in the source marks the matching part of the preview and scrolls it into view.
- Comments show as highlighted text followed by the note; click one to edit it.
- Links work, and never replace the editor: a web address opens in a new tab; a link to a Markdown, LaTeX or text file opens that file in txted, with unsaved work kept as a draft (`Cmd`-click for a new tab); a link to any other file beside the document (`plot.py`, a PDF, a picture) shows it in a new tab, text files as plain text.
- Pictures with a path relative to the document show in the preview.
- HTML comments such as `<!-- eq:loss -->` are hidden. Other HTML in the document is shown as text and is never run.

## Preview (LaTeX)

For LaTeX files the same three layouts show the real PDF, built with your own TeX installation.
It needs `latexmk` and `synctex` (part of TeX Live and MacTeX); without them the pane says so and the editor works as before.

- The PDF is rebuilt each time you save (`Cmd-S`), and when the file changes on disk. A 35-page paper takes about half a second. The previous pages stay on screen until the new ones are ready, at the same place.
- The PDF follows the files on disk, whoever changes them. When another program (an agent, git, another editor) changed a file of the paper, the next time txted looks (a file is opened, or the window comes back to the front) the PDF is rebuilt, and the tag at the top right names the file: "Built in 3.9 s: scale.tex changed".
- It is always the whole paper. A file pulled in with `\input`, `\include` or `\subfile` is built through its main file: the one named by a first line `% !TEX root = ../main.tex`, or else the file with `\documentclass`, in the same folder or up to three folders above, that includes it.
- Click anywhere in the PDF to put the cursor on that source line. When the text comes from another file of the paper, that file opens at the line; unsaved work in the file you leave is kept as a draft.
- The links of the PDF work: a click on a table-of-contents entry, a reference or a citation goes there inside the PDF, and a **Back** button at the top right returns to where you were. A web address opens in a new tab. Links light up under the pointer; a click anywhere else on the page goes to the source.
- Moving the cursor in the source marks the matching line in the PDF and scrolls it into view. Both directions stay right while you have unsaved edits.
- Errors are listed above the pages with file, line and the text TeX stopped at; click one to go there.
- Comments show as notes beside the pages, each level with its line, for the whole paper. A comment you add, change or remove shows there at once, with no build. Click a note to edit or remove the comment; a note of another file opens that file with the comment ready to edit. Point at a note to read it in full and light up its line. The **Notes** button at the top right hides them.
- Commented text is also shown in the comment color after the next build. The preview defines the comment macro itself, so `\cmt` needs no definition for it.
- Zoom with the `-` / `+` buttons at the top right of the pane, by pinching, or with `Cmd`-scroll; a click on the percentage fits the page to the pane again.
- Build files (`.aux`, `.log`, the PDF) go to `~/.txted/build/`, never next to your document.
- The engine is pdfLaTeX. A line `% !TEX program = xelatex` (or `lualatex`) in the main file changes it, and a `latexmkrc` that sets `$pdf_mode` is respected. Shell escape is off.

## Sidebar: files and outline

Two buttons at the left of the toolbar open a sidebar on the left.

**Outline** lists the headings of the document (`#` headings in Markdown, `\section` and friends in LaTeX).
Click one to go there; the section holding the cursor is highlighted.
For a LaTeX paper made of several files it is the structure of the whole paper, in reading order, whichever file is open: a click on a heading of another file opens that file there, and the highlight shows where the open file sits in the paper.

**Files** shows the folder of the open file: its sub-folders and the Markdown, LaTeX and text files in them.
**Up** shows the parent folder.
The drop-down next to it sets the order: by name, by last modified (newest first, with how long ago), or by type. Folders always come first.

- Click a file to open it in this tab; `Cmd`-click opens it in a new tab.
- You are never asked to save first. Unsaved comments and edits are kept as a draft, and are back, still unsaved, when you return to the file.
- A red dot marks the files that have unsaved work.

## Layout and theme

- Every edge between two areas can be dragged: the bar between source and preview, the right edge of the sidebar, the left edge of the side panel. Double-click an edge to put it back.
- The small half-filled disc at the far right of the toolbar switches between the light and the dark theme. Until you use it, txted follows your system setting.
- Sizes, theme, layout and sort order are remembered in the browser.

## Side panels

The toolbar opens three side panels:

- **Comments**: every comment in the file; click to jump, `x` to remove.
  For a LaTeX paper made of several files it lists the whole paper, one group per file in reading order, whichever file is open.
  A click on a comment of another file opens that file there; comments you have not saved yet in other files are included and marked "unsaved".
- **History**: earlier versions of the file; click one to load it as an unsaved change.
- **Settings**: comment delimiters per file type, the comment color, and the line width of the source and of the preview.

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

For LaTeX, add this line to the preamble so the file compiles with comments in place when you build it yourself (it prints the text and drops the comment; the preview in txted does not need it):

```latex
\newcommand{\cmt}[2]{#1}
```

## Saving and versions

- Nothing is written to your file until you save: the toolbar shows "Modified" until then.
- Unsaved work is not lost if you switch files, close the tab or the browser crashes: about a second after you stop typing it is kept as a draft in `~/.txted/drafts/`, and restored as unsaved changes the next time the file is opened.
  Closing or reloading the tab within that second also keeps it, for documents up to about 60 kB; for larger ones the browser asks before leaving.
  You can discard restored changes; discarded text goes to the history.
  If the file changed on disk in the meantime, you choose between your unsaved version and the one on disk, and the other stays in the history.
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

The Settings panel covers the delimiters, the comment color, and how many characters fit on a line in the source and in the preview.
**Reset to defaults** fills the form with the original settings; nothing changes until you press Save settings.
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
| Error "browser bundle missing" | `npm ci` in the project folder |
| Config error at start | Fix the named setting in `~/.txted/config.json`, or move the file away to return to defaults |
| LaTeX preview: "latexmk was not found" | Install TeX Live or MacTeX. txted looks in your `PATH`, then in `/Library/TeX/texbin`, `/usr/local/bin`, `/opt/homebrew/bin` |
| LaTeX preview: "cannot tell which file is the main document" | Add a first line to the file: `% !TEX root = <path of the main file>` |
| LaTeX preview looks stuck on old errors | Delete the document's folder under `~/.txted/build/`; the next save builds from scratch |

The log is `~/.txted/server.log`, one JSON object per line; it records events and paths, never file contents.
The folder `~/.txted/` is readable by you only, since the history holds copies of your documents.
In the browser console, `window.txted` gives access to the editor (`view`), the parsed comments (`comments()`) and the config (`config()`).
Set `TXTED_HOME` to use a different state folder, for experiments or tests.

## Dependencies

To run, txted needs Node and nothing else: the server and the command line use only Node's built-in modules.
The LaTeX preview also uses the TeX installation of your machine, if there is one.
The page makes no request to the internet; editor, preview and math fonts are served from your machine.

The packages below are needed to build the page.
`npm ci` downloads them and bundles them into `dist/`, which is what the browser loads.

| Package | Used for | License |
|---|---|---|
| `codemirror` | the editor: standard setup (line numbers, search, undo) | MIT |
| `@codemirror/state` | the editor: document, selection, changes | MIT |
| `@codemirror/view` | the editor: drawing, highlights and chips, shortcuts | MIT |
| `@codemirror/commands` | the editor: undo steps | MIT |
| `@codemirror/language` | the editor: syntax coloring | MIT |
| `@codemirror/lang-markdown` | Markdown syntax in the source | MIT |
| `@codemirror/legacy-modes` | LaTeX syntax in the source | MIT |
| `@lezer/highlight` | syntax colors of the source editor | MIT |
| `markdown-it` | Markdown to HTML for the preview | MIT |
| `katex` | math in the preview; its fonts are built into `dist/app.css` | MIT |
| `pdfjs-dist` | shows the PDF in the LaTeX preview (pdf.js, by Mozilla) | Apache 2.0 |
| `esbuild` | the bundler; a build tool, not part of the page | MIT |

- `package.json` declares these packages; `package-lock.json` pins the exact version and checksum of each, and of the packages they bring in. Both files are in the repository.
- The packages that end up in the page are under the MIT license, except `pdfjs-dist` (Apache 2.0) and `entities` (BSD 2-Clause), which `markdown-it` brings in.
- To move to newer versions: `npm update`, then `npm run check`, and commit both files. `npm audit` lists known vulnerabilities.
- A unit test (`test/dependencies.test.js`) fails when the code imports a package that is not declared, when this table and `package.json` disagree, or when the server starts to need a package.

## Development

```bash
npm ci         # install and build
npm run dev    # rebuild the bundle on every change
npm test       # unit tests (Node's test runner, no extra dependency)
npm run check  # build, then test
```

The server is plain Node with no dependencies; the page is CodeMirror 6 bundled by esbuild.
When the code is newer than the running server, the next `txted <file>` restarts it.

| To know | Read |
|---|---|
| Conventions, rules and the steps of a change, for contributors and coding agents | [AGENTS.md](AGENTS.md) |
| Which file does what, the layers, the routes of the server | [docs/dev/CODEMAP.md](docs/dev/CODEMAP.md) |
| Why things are the way they are, and what has bitten before | [docs/dev/AGENT_NOTES.md](docs/dev/AGENT_NOTES.md) |
| The comment syntax, for programs that read or write comments | [docs/comment-format.md](docs/comment-format.md) |

The page itself is checked in real browser engines, WebKit and Chromium, by the scripts in [checks/browser/](checks/browser/README.md).
They need Playwright, which is installed separately in that folder and is not needed to use txted.
On GitHub, every push installs from a clean checkout, builds and runs the unit tests on macOS and Linux (`.github/workflows/check.yml`).

## Feedback

Reports and wishes are welcome as [issues on GitHub](https://github.com/alexxthiery/txted/issues).
For something that went wrong, say what you did, what you expected and what happened, and add:

```bash
txted --status   # server, version of the code, where the log is
```

together with your browser and its version.
The log, `~/.txted/server.log`, records events and file paths, never the text of your documents; look at the paths before sharing it.

## Limits

- The Markdown preview has no footnotes, and a comment whose text spans several paragraphs is highlighted only in part.
- The LaTeX preview follows saves, not typing. Its jumps and its notes are exact to the line, not to the word; after heavy unsaved rewriting a note can sit a line or two off until you save. Text in the PDF cannot be selected or searched. A change of the comment color shows in the PDF after the next change to the document.
- Comments cannot be nested or overlap.
- One file per tab: opening another file from the sidebar replaces the current one, and the undo history of the tab starts again.

## License

MIT; see [LICENSE](LICENSE).
The packages bundled into the page keep their own licenses, listed under Dependencies.
