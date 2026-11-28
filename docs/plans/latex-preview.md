# LaTeX preview

Record of what was agreed on 2026-11-28 and built the same day.
Not kept up to date: the current state is in `README.md` and `docs/dev/`.

## Goal

A LaTeX preview that is fast, responsive and useful: the real PDF next to the source, with jumps in both directions.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| What is shown | the real PDF, built by the user's `latexmk` | every package and macro works; it is what gets submitted |
| When it builds | on save, and when the file changes on disk | half-typed LaTeX is rarely valid; a document is only written by an explicit save |
| Display | pdf.js (`pdfjs-dist`, Apache 2.0), a new build-time package | the browser's own PDF viewer reports no clicks and loses the scroll position |
| Jumps | `synctex` command, asked through the server | already installed with TeX; a lookup takes under 10 ms |
| Multi-file papers | the main file is found from `% !TEX root`, or by searching for the file with `\documentclass` that includes the open one | the user's papers are `main.tex` plus `\input{sections/...}` |
| Build files | `~/.txted/build/` | documents live in a synced folder |
| Markdown includes | left alone | Markdown has no standard include; the user's Markdown papers are joined by a build script |

## Measured on the user's machine

| Step | Time |
|---|---|
| 35-page math paper, rebuild after one edit | 0.6 s |
| same, nothing changed | 0.05 s |
| lookup, either direction | under 10 ms |
| 7-page paper, from `Cmd-S` to the new page on screen | 0.4 s: save 3 ms, TeX run 0.32 s, reading and drawing the PDF 0.05 s |

## Steps, as built

1. Pure text rules with tests: includes and `% !TEX` lines (`src/texproject.js`), errors in a log (`src/texlog.js`), synctex answers (`src/synctex.js`), line numbers across unsaved edits (`lineMap` in `src/textdiff.js`).
2. Server: main-file search (`server/texroot.js`), build service with an injected process runner (`server/latex.js`), four routes. One test runs the real tools.
3. Page: `src/texview.js` behind the existing previewer interface; `src/preview.js` learned about previews that follow the disk.
4. Checked in a headless Chromium with a throwaway script (23 checks): build, both jumps, unsaved edits, errors, file switch, zoom, themes.

## Left for later

Listed in `docs/dev/AGENT_NOTES.md` under "Ideas for later" and "Known limits".
