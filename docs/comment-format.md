# Comment format

How txted writes comments into Markdown and LaTeX files.
This page is the reference for people and for AI agents that read or write these comments.
The parser is `src/comments.js`.

## Shape of a comment

A comment wraps a piece of the document and attaches a remark to it:

```
open TEXT mid COMMENT close
```

`TEXT` is the part of the document being commented on; it stays in place, unchanged.
`COMMENT` is the remark, as free text.
`open`, `mid` and `close` are delimiters set per file type in `~/.txted/config.json` (`syntax.md`, `syntax.tex`).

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

## LaTeX preamble

A `.tex` file with comments compiles once the macro is defined.
This definition prints the text and drops the comment:

```latex
\newcommand{\cmt}[2]{#1}
```

## Listing the comments of a file

An agent does not need to parse the syntax itself:

```bash
txted comments paper.tex
```

prints every comment as JSON, using the delimiters of the current config:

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

- The `/rewrite` skill reads the Markdown form, but its pattern rejects a `TEXT` that contains `}}`, which occurs in math such as `$\frac{a}{\sqrt{b}}$`.
  txted accepts and displays such comments; `/rewrite` skips them.
- `/rewrite` treats every comment as a rewrite instruction, including questions and remarks.
- After `/rewrite` has tagged a block as `{{#abc123 TEXT [[...]]}}`, txted shows `#abc123` as part of the text until the block is cleaned up.
- In LaTeX, a selection that starts or ends inside `\(...\)` or `\[...\]` math, inside an environment, or inside a `%` line comment can produce a file that does not compile, even though the comment itself is well formed.
- Changing the delimiters in the settings does not convert comments already written in files.
