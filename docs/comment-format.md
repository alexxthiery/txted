# Comment format

How txted writes comments into Markdown and LaTeX files.
This page is the reference for people and for AI agents that read or write these comments.
The parser is `src/text/comments.js`; which syntax a file uses is decided in `src/text/filesyntax.js`.

## Shape of a comment

A comment wraps a piece of the document and attaches a remark to it:

```
open TEXT mid COMMENT close
```

`TEXT` is the part of the document being commented on; it stays in place, unchanged.
`COMMENT` is the remark, as free text.
`open`, `mid` and `close` are the delimiters.
Almost every file uses the default ones below; a file that uses others says so itself (see "Which syntax a file uses").

Default delimiters:

| File type | Extensions | Written as |
|---|---|---|
| `md` | everything not listed below | `{{ TEXT [[COMMENT]] }}` |
| `tex` | `.tex`, `.sty`, `.cls`, `.bib` | `\cmt{TEXT}{COMMENT}` |

## Examples

Markdown:

```markdown
The estimator is {{ asymptotically unbiased [[needs a proof or a citation]] }} under the null.
```

LaTeX:

```latex
The estimator is \cmt{asymptotically unbiased}{needs a proof or a citation} under $H_0$.
```

Without the comment, both lines read "The estimator is asymptotically unbiased under ...".

## Which syntax a file uses

The delimiters can be changed per machine, in the Settings panel (`syntax.md` and `syntax.tex` in `~/.txted/config.json`).
A file must still read the same on every machine, so a file whose comments are not in the default syntax carries one line that shows a comment on the words `TEXT` and `COMMENT`:

```markdown
<!-- txted comments: <<TEXT || COMMENT>> -->
```

```latex
% txted comments (matched braces): \note{TEXT}{COMMENT}
```

`(matched braces)` is there when braces are matched in pairs, as in a LaTeX macro (`balanced: true` in the config).
The line is a comment of the language, so neither Markdown nor TeX prints it.

A file is read with, in this order:

1. the syntax of its line, if it has one;
2. the default syntax, if the file has comments in it;
3. the setting of the machine, if the file has comments in it;
4. for a file of a LaTeX paper, the syntax of the paper: that of the first file of the paper, in the order the paper reads, that has comments;
5. the setting of the machine.

So a file that has comments keeps the way they are written, whatever the setting is or becomes.
The last two only decide how the first comment of a file is written.
In a LaTeX paper that is the way the other files of the paper are written, because the preamble of a paper defines one comment macro: a first comment written with another macro would stop the paper from compiling for its authors.
The files of a paper are the main document and what it pulls in with `\input`, `\include` and `\subfile`, directly or through other files.
A subfile (`\documentclass[main.tex]{subfiles}`) belongs to the paper of the main file it names.
Markdown files have no such tie: each one is on its own.

txted keeps the line itself:

- it adds the line with the first comment written in another syntax than the default, at the top of the file: after the front matter of a Markdown file, after the leading `%` lines of a LaTeX file;
- it removes the line with the last comment;
- new comments are always written in the syntax of the file;
- every file that needs the line gets its own, also in a paper: a file must read the same when it is sent alone;
- **Settings > This file > Rewrite them as ...** rewrites every comment of the open file in the syntax of the machine, in one undo step.

Rules for the line:

- It may stand on any line of the file; the first one counts. In Markdown, a line inside a fenced code block is an example and does not count.
- A file in the default syntax needs no line and gets none.
- A line that starts with `txted comments` and cannot be read is an error: txted reports it with its line number and writes no comment to the file until it is corrected or removed, and `txted comments` fails.
- The delimiters cannot contain the words `TEXT` or `COMMENT`, nor a line break, nor `-->` in Markdown; the settings refuse such delimiters.

When you write comments by hand or from a program: use the syntax of the file.
That is the one of its line, or the default when it has no line.
For the first comment of a file of a LaTeX paper, use the syntax of the other files of the paper, and add the line when that is not the default.
Leave the line in place; when you remove the last comment of a file you may remove the line too.

## What counts as a comment (reading)

These rules decide what txted, and `txted comments`, recognise in a file.

1. Whitespace around the Markdown delimiters is optional: `{{text[[x]]}}` and `{{ text [[x]] }}` are the same comment.
   In LaTeX, spaces and line breaks may come before an opening brace, as TeX allows: `\cmt {text}` and `\cmt{text}` followed by `{comment}` on the next line both work.
   Whitespace at the edges of `TEXT` in Markdown and at the edges of `COMMENT` everywhere is not significant.
2. `TEXT` and `COMMENT` may span several lines.
3. Comments do not nest and do not overlap.
4. Markdown (`balanced: false`): `TEXT` cannot contain `{{` or `[[`; `COMMENT` cannot contain `{{` or `]] }}`.
   An opening `{{` that is followed by another `{{` before its `[[ ... ]] }}` is ordinary text, so math such as `$e^{{-x}}$` is left alone.
5. LaTeX (`balanced: true`): braces inside `TEXT` and `COMMENT` must be balanced; `\{` and `\}` do not count.
   So `\cmt{\frac{a}{\sqrt{b}}}{check the sign}` is one comment on the whole fraction.

## What txted writes (writing)

The editor is stricter when it writes a comment than when it reads one; follow the same rules when writing comments by hand or from a program.

1. `TEXT` and `COMMENT` are not empty.
2. The comment must read back exactly as written under the rules above; otherwise the editor refuses it and says why.
3. LaTeX only: `COMMENT` has no bare `%` (write `\%`), because `%` would comment out the closing brace.
4. LaTeX only: `TEXT` holds an even number of `$`, so that the macro does not start in text and end inside math.
5. LaTeX only: when `TEXT` starts with a command name, its backslash is part of `TEXT`: `\cmt{\alpha}{...}`, never `\\cmt{alpha}{...}`.

## LaTeX: the definition of the macro

TeX stops at a macro that nothing defines, so a `.tex` file with comments builds only where `\cmt` is defined.
The preview of txted defines it itself.
For every other build of the paper (a terminal, Overleaf, a script), a file with comments carries this line, unless the macro is defined already:

```latex
\providecommand{\cmt}[2]{#1}% txted: the paper builds with comments in it
```

It prints the text and drops the comment.
`\providecommand` leaves a definition of the paper's own in place, so a paper may define the macro as it likes, for example to print the comments in the margin.

txted keeps the line itself:

- it adds the line when it writes or changes a comment in a file, if neither that file nor another file of the paper defines the macro (with `\newcommand`, `\providecommand`, `\def`, `\NewDocumentCommand` or their kin);
- in a file that has `\begin{document}` the line comes right after it, since the preamble of a subfile is not read when the paper is built from its main file; in any other file it comes at the top, after the leading `%` lines and the syntax line;
- it removes the line with the last comment of the file; a definition without the words `% txted` after it was written by the authors and is never touched;
- a file written with another macro gets the line for that one (`\providecommand{\note}[2]{#1}% txted: ...`), and rewriting the comments of a file from the Settings panel rewrites the line with them;
- a syntax that is not a macro of two arguments has nothing to define and gets no line.

When you write comments by hand or from a program: add the line with the first comment of a file, if the paper does not define the macro, and remove it with the last.
A paper may instead define the macro once in its preamble, with `\newcommand{\cmt}[2]{#1}`: txted then writes no line into its files.

## Listing the comments of a file

An agent does not need to parse the syntax itself:

```bash
txted comments paper.tex
```

prints every comment as JSON, read with the syntax of the file (see "Which syntax a file uses"):

```json
{
  "file": "/abs/path/paper.tex",
  "type": "tex",
  "comments": [
    { "line": 4, "text": "asymptotically unbiased", "comment": "needs a proof or a citation" }
  ]
}
```

`line` is the 1-based line where the commented text starts.

## Resolving a comment

To resolve a comment, replace the whole `open TEXT mid COMMENT close` span by the final text, with no delimiters left.
When the comment asks for a change, that is the corrected text; when it needs none (a question answered elsewhere, a remark), it is `TEXT` as it was.

## Known limits

- A reader made of one regular expression, without the rules above, typically rejects a `TEXT` that contains `}}`, which occurs in math such as `$\frac{a}{\sqrt{b}}$`.
  txted accepts and displays such comments; `txted comments <file>` lists them.
- A tool that marks a block as taken by writing an identifier after the opening, as in `{{#abc123 TEXT [[...]]}}`, changes the text: txted shows `#abc123` as part of the text until the block is cleaned up.
- In LaTeX the commented text is the argument of a macro, and some text cannot be one: a selection that holds `\verb` or a `verbatim` environment, or that starts inside a `%` line comment, gives a file that does not compile, even though the comment itself is well formed. A selection that starts in the text and ends inside a formula, a list or a cell of a table does compile with the definition above, and is rarely what was meant.
- txted looks for a definition of the macro in the `.tex` files of the paper, not in its class and style files: a paper that defines the macro there gets the line too, which changes nothing in what it prints.
- A file that already has comments and no definition, written by hand or before txted wrote the line, gets the line the next time txted writes or changes a comment in it, not when it is opened.
- Changing the delimiters in the settings does not convert comments already written in files: each file keeps its own until it is rewritten from the Settings panel, one file at a time.
- A file written by hand in a non-default syntax, without the line, is read only on a machine set to that syntax, or as a file of a paper whose syntax it is. txted adds the line the first time it writes a comment to such a file, and when the setting of the machine changes while the file is open.
- A folder of Markdown files is not a project: a file without comments gets its first one in the syntax of the machine, whatever the files next to it use.
