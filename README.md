# txted

**Comment on your draft the way you would on paper. Your AI agent reads the comments from the file.**

txted is a small editor for LaTeX and Markdown.
Select a few words, attach a comment, and it stays in the source as ordinary text, next to what it is about.
Hand the file to an agent and it knows what to change, and where.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png">
  <img src="docs/images/hero-light.png" alt="A LaTeX paper open in txted. Left: the source, with comments shown as chips after the text they are about. Right: the built PDF, with the same comments as notes beside the page.">
</picture>

- **Local.** It runs as a tab in your browser, served by a small program on your machine. Nothing leaves it.
- **LaTeX and Markdown.** The real PDF for LaTeX, a typeset preview for Markdown, each beside its source.
- **Plain files.** A comment is a few characters in your `.tex` or `.md` file. No account, no database, nothing to export.

## How it works

### 1. Select, press `Cmd-K`, type

<img src="docs/images/comment-box.png" width="640" alt="Three words are selected in the source and the comment box is open below them, with a comment typed in.">

The comment then shows as a chip after the text.
Click the chip to change or remove it; right-click on a selection works too.
In a Markdown file you can also select in the preview and comment there, without looking at the source.

### 2. The comment is in the file

```latex
The estimator is \cmt{asymptotically unbiased}{needs a proof or a citation} under $H_0$.
```

```markdown
The estimator is {{ asymptotically unbiased [[needs a proof or a citation]] }} under the null.
```

Nothing else is stored anywhere: the file is the whole truth, and it goes into git like any other change.
A LaTeX paper still compiles: with a comment, txted writes the one line that defines the macro, which prints the text and drops the comment.

### 3. Your agent reads it

Say it in your own words:

> Resolve the comments in `paper.tex`. Each is written `\cmt{text}{comment}`: do what the comment asks, then replace the whole of it by the final text.

Or hand over the comments as data, whatever the syntax (the delimiters can be changed, and a file that uses other ones says so in one line, so it reads the same on every machine):

```bash
txted comments docs/sample/notes.md
```

```json
{
  "file": "/home/you/txted/docs/sample/notes.md",
  "type": "md",
  "comments": [
    {
      "line": 7,
      "text": "the sum over neighbouring pairs",
      "comment": "say which lattice: square, or any graph?"
    },
    {
      "line": 19,
      "text": "$m = \\tanh(\\beta (J z m + h))$",
      "comment": "derive this in two lines, do not just state it"
    }
  ]
}
```

The exact rules, for a program that reads or writes comments, are in [docs/comment-format.md](docs/comment-format.md).

## What else it does

**A typeset preview for Markdown**, with math, tables and pictures.
It follows your typing and your cursor; click in it to go to that word in the source.

<img src="docs/images/markdown.png" alt="A Markdown file: source on the left, typeset preview on the right with formulas, a numbered list and a table.">

**The whole paper at a glance.**
For a paper made of several files, the outline and the comments of every file, in reading order; a click opens the right file at the right line.

<img src="docs/images/paper.png" alt="A LaTeX section file with the outline of the whole paper on the left and the comments of every file of the paper on the right.">

- **The real PDF for LaTeX.** Built with your own TeX at every save, so it is exact with every package. Click in the PDF to go to the source line; move the cursor and its line is marked in the PDF. Links in the PDF work.
- **Comments beside the PDF.** Each comment of the paper is a note next to its line of the page; click one to amend or remove it. No rebuild needed.
- **Nothing gets lost.** Unsaved text is kept when you switch files or close the tab, and offered back. Every save keeps a version you can return to.
- **The rest.** Find and replace, a file tree, light and dark, and long documents: a 1 MB file stays smooth to type in and to scroll.

## Try it

On a Mac, from nothing to a working editor:

```bash
# 1. Node (skip if `node --version` prints 22.13 or more). With Homebrew:
brew install node

# 2. txted
git clone https://github.com/alexxthiery/txted.git
cd txted
npm ci       # installs the exact package versions of package-lock.json, builds the page into dist/ and, on a Mac, Txted.app
npm link     # puts the "txted" command on your PATH

# 3. the sample paper shown above
txted docs/sample/notes.md
txted docs/sample/paper/sections/introduction.tex   # needs TeX; press Split to see the PDF
```

Then open a file of your own: `txted paper.tex`.
`Cmd-S` saves; Split shows the preview beside the source.
On a Mac, files also open from Finder: right-click > Open With > Txted.

| Needed | Notes |
|---|---|
| Node 22.13 or later | Runs the server and the command line; `npm` comes with it. Nothing else is needed to run txted. Without Homebrew, use the installer from [nodejs.org](https://nodejs.org). |
| TeX, optional | Only for the LaTeX preview: the `latexmk` and `synctex` programs. [MacTeX](https://tug.org/mactex/) has both (`brew install --cask mactex-no-gui`); with the smaller BasicTeX, add `sudo tlmgr install latexmk`. |
| A current browser | Checked in WebKit 18.5, the engine of Safari 18, and in Chromium (Chrome). Firefox should work but is not checked. |
| macOS or Linux | Daily use is on macOS. On Linux, installing, the unit tests and the page (in WebKit and Chromium, in a container) are checked; the LaTeX preview and everyday desktop use are not. The Finder launcher and the system save dialog are macOS only. Windows is not supported. |

- `npm ci` refuses to install on a Node older than 22.13, instead of failing later.
- If `npm link` answers "permission denied" (Node from the nodejs.org installer), run `sudo npm link`.
- Without `npm link`, run `node bin/txted.js <file>` from the folder.
- Nothing is installed outside the project folder except the `txted` command and, on a Mac, `~/Applications/Txted.app`; your settings, drafts and history go to `~/.txted/`.

Everything else is in the [manual](docs/manual.md): every key, both previews in detail, settings, drafts and history, troubleshooting, opening files from Finder, updating and uninstalling.

## Feedback

Reports and wishes are welcome as [issues on GitHub](https://github.com/alexxthiery/txted/issues).
For something that went wrong, say what you did, what you expected and what happened, and add:

```bash
txted --status   # server, version of the code, where the log is
```

together with your browser and its version.
The log, `~/.txted/server.log`, records events and file paths, never the text of your documents; look at the paths before sharing it.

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

## Working on txted

Conventions and the steps of a change, for contributors and coding agents, are in [AGENTS.md](AGENTS.md); the map of the code is [docs/dev/CODEMAP.md](docs/dev/CODEMAP.md).
The pictures on this page are taken by a script from the sample paper: `node checks/browser/screenshots.mjs`.

## License

MIT; see [LICENSE](LICENSE).
The packages bundled into the page keep their own licenses, listed under Dependencies.
