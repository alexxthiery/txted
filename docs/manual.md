# txted manual

Everything txted does, in detail. The overview, with pictures and the install steps, is the [README](../README.md).

| Section | About |
|---|---|
| [Use](#use) | opening files, every key and gesture |
| [Preview (Markdown)](#preview-markdown), [Preview (LaTeX)](#preview-latex) | what the two previews show and how they follow you |
| [Sidebar](#sidebar-files-and-outline), [Layout and theme](#layout-and-theme), [Side panels](#side-panels) | the parts of the window |
| [Comments and agents](#comments-and-agents) | handing comments to an agent |
| [Saving and versions](#saving-and-versions), [Settings](#settings) | drafts, history, what can be changed |
| [Troubleshooting](#troubleshooting) | when something looks wrong |
| [Open files from Finder](#open-files-from-finder-macos), [Update](#update), [Uninstall](#uninstall) | living with it |
| [Development](#development), [Limits](#limits) | working on txted; what it does not do |

## Use

```bash
txted paper.md            # opens the file in a browser tab
txted intro.tex notes.md  # one tab per file
```

The first call starts a local server in the background; later calls reuse it.
A file that does not exist yet is created on the first save.

| Action | How |
|---|---|
| Comment on the selection | `Cmd-K`, right-click on the selection, or the Comment button; in the source, or in the [Markdown preview](#preview-markdown) |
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
- Math between `$...$` and `$$...$$` is typeset with KaTeX. So are the display environments of amsmath written without `$$`, as Pandoc reads them: `\begin{align*} ... \end{align*}`, and `equation`, `gather`, `alignat`. Formulas carry no numbers and `\label` is dropped.
- A paper written for Pandoc is drawn as one:
  - the header of settings at the top (`---`, `title: ...`, `---`) becomes a title block with its title, subtitle, author and date; its other settings are not shown;
  - a fenced div with a title (`::: {.keypoint title="In brief"}` ... `:::`) is a box, and a definition, an example, a theorem or a proof names itself in the title of its box;
  - the attributes after a heading (`{#sec:intro .unnumbered}`) and of a span (`[text]{.smallcaps}`, `[]{#ref-1}`) are hidden, also in the outline;
  - `--` and `---` are dashes, and a line that holds only a TeX command (`\appendix`, `\newpage`) is not drawn.
- Tables are centred, and so is a caption written above one as a paragraph that starts with `**Table 1.**`.
- A link to a place in the document leads there: `[1](#ref-1)` goes to the heading, div or span that carries `{#ref-1}`.
- In Split, click anywhere in the preview to put the cursor on that word in the source. Drag to select text instead of jumping.
- In Preview, which is for reading, a click stays in the preview; it only marks the place, so the source is there when you switch back.
- To comment without going to the source, select text in the preview and press `Cmd-K`, right-click the selection, or use the Comment button. The comment is written on the text of the file that the selection shows. While you type it, what it will be on is highlighted, which can be more than you selected: a comment starts and ends at a word, and a selection that cuts a formula, bold text, a link, a citation, a TeX command or code takes all of it. So a comment made here is never on a part of a formula.
- Such a selection stays inside one paragraph, list item or table cell. What is drawn but is not text of the file (the title block, the title of a box) and blocks of code are commented in the source; txted says so instead of guessing.
- Moving the cursor in the source marks the matching part of the preview and scrolls it into view.
- Comments show as highlighted text followed by the note; click one to edit it. A comment on a formula, or on a part of one, highlights the whole formula.
- Links work, and never replace the editor: a web address opens in a new tab; a link to a Markdown, LaTeX or text file opens that file in txted, with unsaved work kept as a draft (`Cmd`-click for a new tab); a link to any other file beside the document (`plot.py`, a PDF, a picture) shows it in a new tab, text files as plain text.
- Pictures with a path relative to the document show in the preview.
- HTML comments such as `<!-- eq:loss -->` are hidden. Other HTML in the document is shown as text and is never run.

## Preview (LaTeX)

For LaTeX files the same three layouts show the real PDF, built with your own TeX installation.
It needs `latexmk` and `synctex` (part of TeX Live and MacTeX); without them the pane says so and the editor works as before.

- The PDF is rebuilt each time you save (`Cmd-S`), and when the file changes on disk. A 35-page paper takes about half a second. The previous pages stay on screen until the new ones are ready, at the same place.
- The PDF follows the files on disk, whoever changes them. When another program (an agent, git, another editor) changed a file of the paper, the next time txted looks (a file is opened, or the window comes back to the front) the PDF is rebuilt, and the tag at the top right names the file: "Built in 3.9 s: scale.tex changed".
- It is always the whole paper. A file pulled in with `\input`, `\include` or `\subfile` is built through its main file: the one named by a first line `% !TEX root = ../main.tex`, or else the file with `\documentclass`, in the same folder or up to three folders above, that includes it.
- A document that reads the labels of another one (`\externaldocument{main}` of the `xr` packages, as the later volume of a book does) has that other document built first, so references into it show their numbers and not "??". The other document must be a main file in the same folder. The first build then takes the time of both.
- Click anywhere in the PDF to put the cursor on that source line. When the text comes from another file of the paper, that file opens at the line; unsaved work in the file you leave is kept as a draft. A click leads only to a file of the paper: where TeX gives a place to a file of a package, as LuaLaTeX does for the first page of some papers, nothing happens.
- The links of the PDF work: a click on a table-of-contents entry, a reference or a citation goes there inside the PDF, and a **Back** button at the top right returns to where you were. A web address opens in a new tab. Links light up under the pointer; a click anywhere else on the page goes to the source.
- Moving the cursor in the source marks the matching line in the PDF and scrolls it into view. Both directions stay right while you have unsaved edits.
- Errors are listed above the pages with file, line and the text TeX stopped at; click one to go there.
- Comments show as notes beside the pages, each level with its line, for the whole paper. A comment you add, change or remove shows there at once, with no build. Click a note to edit or remove the comment; a note of another file opens that file with the comment ready to edit. Point at a note to read it in full and light up its line. A comment that runs over several lines of the source is marked on every line of the page that holds its text; one written on a single line is marked on the first line of the page that this source line reaches, since TeX records where a line of the source went, not where a word did. The **Notes** button at the top right hides them.
- Commented text is also shown in the comment color after the next build. The preview defines the comment macro itself, so `\cmt` needs no definition for it. A comment builds wherever it builds with the paper's own definition of the macro: on a whole formula, on a row of an alignment or of a table, on an exponent. A part of a formula keeps its own color (the note beside the page marks it), and a comment that runs over several cells is colored up to the end of the first.
- Zoom with the `-` / `+` buttons at the top right of the pane, by pinching, or with `Cmd`-scroll; a click on the percentage fits the page to the pane again.
- Build files (`.aux`, `.log`, the PDF) go to `~/.txted/build/`, never next to your document.
- **Rebuild**, above the PDF, builds it again from nothing: the build files of the paper are removed first, then the saved files are typeset as on a first build, which takes longer than a build after a save. You do not need it to see a change: saving does that. It is for an error that stays listed although the source is right, which happens when an earlier build left a broken file behind, or when what was missing (a package, a font) has been installed since.
- The engine is pdfLaTeX, unless the paper is written for another one: LuaLaTeX when a file of it loads fonts by name (`fontspec`, `unicode-math`, `polyglossia`, `\setmainfont`), as the papers Pandoc makes do, or runs Lua (`luacode`, `\directlua`); XeLaTeX when it loads what only XeLaTeX has (`xeCJK`, `mathspec`). A line `% !TEX program = xelatex` (or `pdflatex`, `lualatex`) in the main file decides instead, and a `latexmkrc` that sets `$pdf_mode` is respected. Shell escape is off.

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
The full format, with its rules and limits, is in [docs/comment-format.md](comment-format.md).

Two ways to hand comments to an agent:

1. Point the agent at the file and at `docs/comment-format.md`.
2. Give it structured output, whatever syntax the file uses:

   ```bash
   txted comments paper.tex
   ```

   prints each comment as JSON with its line, commented text and comment.

A LaTeX paper with comments also builds outside txted (a terminal, Overleaf, a script).
With a comment, a file gets this line, which prints the text and drops the comment:

```latex
\providecommand{\cmt}[2]{#1}% txted: the paper builds with comments in it
```

- It comes after `\begin{document}`, or at the top of a file that has none, in the same undo step as the comment.
- It goes with the last comment of the file.
- A paper that defines `\cmt` itself, in any of its `.tex` files, gets no such line: your definition decides what a comment prints.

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

The delimiters are those of files that have no comments yet.
A file that has comments keeps the way they are written, so changing the delimiters never turns existing comments into plain text, and a file from someone with other delimiters reads the same on your machine:

- A file whose comments are not in the default syntax says so in one line near its top, for example `% txted comments (matched braces): \note{TEXT}{COMMENT}`. txted adds the line with the first such comment and removes it with the last. Neither Markdown nor TeX prints it.
- New comments are written in the syntax of the file, whatever your setting.
- The top of the Settings panel says how the open file writes its comments and why. When that is not your setting, **Rewrite them as ...** rewrites every comment of the file in your syntax, in one step that undo takes back.
- In a LaTeX paper each file is read with its own syntax, in the Comments panel, in the notes beside the PDF, and in the comment color of the PDF.
- A LaTeX paper keeps one syntax: a file of it that has no comments yet gets its first one as the other files of the paper are written, not with your delimiters. The preamble of a paper defines one comment macro, so a second one would stop the paper from compiling for its authors. The syntax of a paper is that of its first file, in reading order, that has comments.

The details are in [docs/comment-format.md](comment-format.md#which-syntax-a-file-uses).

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
| Banner "Line N says how comments are written in this file, but cannot be read" | The line that starts with `txted comments` was changed by hand. Correct it (the form is in `docs/comment-format.md`) or delete it; until then no comment is written to the file |
| LaTeX preview: "latexmk was not found" | Install TeX Live or MacTeX. txted looks in your `PATH`, then in `/Library/TeX/texbin`, `/usr/local/bin`, `/opt/homebrew/bin` |
| LaTeX preview: "cannot tell which file is the main document" | Add a first line to the file: `% !TEX root = <path of the main file>` |
| LaTeX preview: "... did not build: references into it may show as ??" | The document reads labels of another one that has errors. Open that one, fix what its preview lists, save |
| LaTeX preview: "Unicode character ... not set up for use with LaTeX" | The paper has characters pdfLaTeX cannot print. If it was made for XeLaTeX or LuaLaTeX, add a first line to the main file: `% !TEX program = xelatex` |
| LaTeX preview: a font "cannot be found" or is "not loadable" | With XeLaTeX, a font asked for by its name must be installed in the system; one that only the TeX installation has is found by LuaLaTeX. Remove a `% !TEX program = xelatex` line, or install the font |
| LaTeX preview looks stuck on old errors | Click **Rebuild** above the PDF: it builds from nothing |

The log is `~/.txted/server.log`, one JSON object per line; it records events and paths, never file contents.
The folder `~/.txted/` is readable by you only, since the history holds copies of your documents.
In the browser console, `window.txted` gives access to the editor (`view`), the parsed comments (`comments()`) and the config (`config()`).
Set `TXTED_HOME` to use a different state folder, for experiments or tests.

## Open files from Finder (macOS)

Right-click a file > Open With > Txted.
`npm ci` builds the app, `~/Applications/Txted.app`, and builds it again at every run, so the app follows a moved project folder or a new Node.
In a git worktree or a copy without git, `npm ci` leaves the app as it is and says so: such a folder is usually temporary.
To build the app by hand, without reinstalling:

```bash
macos/make-app.sh  # builds ~/Applications/Txted.app
```

The first time a file is opened this way, macOS may ask whether Txted may access the folder (for example Dropbox); allow it.

## Update

```bash
git pull
npm ci
```

The next `txted <file>` restarts the background server on the new code; refresh the tabs that are open.
Settings, drafts and history are kept: they live in `~/.txted/`, not in the project folder.

## Uninstall

```bash
txted --stop                # stop the background server
npm uninstall -g txted      # remove the command
```

Then delete the project folder and, on a Mac, `~/Applications/Txted.app`.
`~/.txted/` holds your settings, your drafts and the history of your documents; delete it only if you want none of them.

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
| Conventions, rules and the steps of a change, for contributors and coding agents | [AGENTS.md](../AGENTS.md) |
| Which file does what, the layers, the routes of the server | [docs/dev/CODEMAP.md](dev/CODEMAP.md) |
| Why things are the way they are, and what has bitten before | [docs/dev/AGENT_NOTES.md](dev/AGENT_NOTES.md) |
| The comment syntax, for programs that read or write comments | [docs/comment-format.md](comment-format.md) |

The page itself is checked in real browser engines, WebKit and Chromium, by the scripts in [checks/browser/](../checks/browser/README.md).
They need Playwright, which is installed separately in that folder and is not needed to use txted.
On GitHub, every push installs from a clean checkout, builds and runs the unit tests on macOS and Linux (`.github/workflows/check.yml`).

## Limits

- The Markdown preview has no footnotes, and a comment whose text spans several paragraphs is highlighted only in part.
- A comment made in the Markdown preview cannot be on a part of a word or of a formula, nor run over two paragraphs; one that would start outside text in `_underscores_` and end inside it is refused (inside it, or with `*asterisks*`, it works). The LaTeX preview has no such selection.
- Of Pandoc's Markdown the preview draws what [Preview (Markdown)](#preview-markdown) lists, not more: no citations (`[@key]`), no cross-references, no numbers on formulas and theorems, no attributes on pictures and links, no link to a heading by the name Pandoc generates for it. An environment KaTeX does not know (`multline`, `flalign`, `eqnarray`) is shown as its source, in red.
- The LaTeX preview follows saves, not typing. Its jumps and its notes are exact to the line, not to the word; after heavy unsaved rewriting a note can sit a line or two off until you save. Text in the PDF cannot be selected or searched. A change of the comment color shows in the PDF after the next change to the document, or at once with **Rebuild**.
- Comments cannot be nested or overlap.
- Comments are rewritten in another syntax one file at a time, from the Settings panel; there is no rewrite of a whole folder or paper. To move a paper to another macro, rewrite each of its files: each gets the definition of the new macro, unless the paper defines it.
- Markdown files are not tied to each other: in a folder of files from someone with other delimiters, a file without comments gets its first one with your delimiters.
- One file per tab: opening another file from the sidebar replaces the current one, and the undo history of the tab starts again.
