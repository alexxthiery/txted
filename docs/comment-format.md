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
`COMMENT` is the remark, usually starting with a category tag.
`open`, `mid` and `close` are delimiters set per file type in `~/.txted/config.json` (`syntax.md`, `syntax.tex`).

Default delimiters:

| File type | Extensions | Written as |
|---|---|---|
| `md` | everything not listed below | `{{ TEXT [[COMMENT]] }}` |
| `tex` | `.tex`, `.sty`, `.cls`, `.bib` | `\cmt{TEXT}{COMMENT}` |

## Examples

Markdown:

```markdown
The estimator is {{ asymptotically unbiased [[fix: needs a proof or a citation]] }} under the null.
```

LaTeX:

```latex
The estimator is \cmt{asymptotically unbiased}{fix: needs a proof or a citation} under $H_0$.
```

Without the comment, both lines read "The estimator is asymptotically unbiased under ...".

## Categories

A comment may start with a tag followed by a colon.
The tag gives the intent of the remark and selects its color in the editor.

| Tag | Meaning | Example |
|---|---|---|
| `fix` | change this text as instructed | `fix: tighten this sentence` |
| `?` | a question to answer, not a request to rewrite | `?: is this true for heavy tails` |
| `note` | a remark to keep in mind | `note: cite the 2019 paper here` |

Tags are defined in `~/.txted/config.json` (`categories`); the table shows the defaults.
A comment with no tag, or with a tag that is not configured, is still a valid comment and is treated as untagged.

## Parsing rules

1. Whitespace around a delimiter is optional: `{{text[[fix:x]]}}` and `{{ text [[fix: x]] }}` are the same comment.
   Whitespace at the edges of `TEXT` in Markdown and at the edges of `COMMENT` everywhere is not significant.
2. `TEXT` and `COMMENT` may span several lines.
3. Comments do not nest and do not overlap.
4. Markdown (`balanced: false`): `TEXT` cannot contain `{{` or `[[`; `COMMENT` cannot contain `]] }}`.
   An opening `{{` with no `[[ ... ]] }}` after it is ordinary text.
5. LaTeX (`balanced: true`): braces inside `TEXT` and `COMMENT` must be balanced; `\{` and `\}` do not count.
   So `\cmt{\frac{a}{\sqrt{b}}}{fix: check the sign}` is one comment on the whole fraction.
   `COMMENT` cannot contain a bare `%`; write `\%`.
   `TEXT` must hold an even number of `$`, so that it does not start in text and end inside math.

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

prints every comment as JSON, using the delimiters and categories of the current config:

```json
{
  "file": "/abs/path/paper.tex",
  "type": "tex",
  "comments": [
    { "line": 4, "tag": "fix", "text": "asymptotically unbiased", "comment": "needs a proof or a citation" }
  ]
}
```

`line` is the 1-based line where the commented text starts.
`tag` is `null` for an untagged comment.

## Resolving a comment

To resolve a comment, replace the whole `open TEXT mid COMMENT close` span by the final text, with no delimiters left.
For a `fix`, that is the corrected text; for a `?` or `note` that needs no change, it is `TEXT` as it was.

## Known limits

- The `/rewrite` skill reads the Markdown form, but its pattern rejects a `TEXT` that contains `}}`, which occurs in math such as `$\frac{a}{\sqrt{b}}$`.
  txted accepts and displays such comments; `/rewrite` skips them.
- `/rewrite` treats every comment as a rewrite instruction, whatever its tag.
- After `/rewrite` has tagged a block as `{{#abc123 TEXT [[...]]}}`, txted shows `#abc123` as part of the text until the block is cleaned up.
- In LaTeX, a selection that starts or ends inside `\(...\)` or `\[...\]` math, inside an environment, or inside a `%` line comment can produce a file that does not compile, even though the comment itself is well formed.
- Changing the delimiters in the settings does not convert comments already written in files.
