# txted: a README that makes people want to try it

## Context

txted is public at `github.com/alexxthiery/txted` (commit `080ff4e`).
Its README is accurate but is a 326-line reference manual with no picture: a visitor cannot see what the tool looks like, and the one idea that sets it apart is buried in prose.
The owner wants colleagues to try it and give feedback.

Decisions taken with the owner:

| Topic | Decision |
|---|---|
| Who the top of the page speaks to | researchers who write papers or notes in LaTeX or Markdown and hand revisions to an AI agent |
| Visuals | screenshots only, no animation |
| What the screenshots show | a made-up short paper, added to the repo, that newcomers can also open to try txted |
| Scope | README rewritten as a landing page |
| Not now | GitHub topics, badges, social preview image, a release, a comparison with other editors |

Outcome: the first screen of the repo shows the tool and says in one line why to try it; the reference material is still there, one click away.

## What will be built

### 1. A sample paper, `docs/sample/`

A short made-up note on mean-field theory of the Ising model, in both forms, with comments already in it.

- `docs/sample/notes.md`: headings, inline and display math, a list, a table, a quote, a link to a local script, a picture, four or five comments.
- `docs/sample/paper/main.tex` plus `sections/introduction.tex` and `sections/mean-field.tex`: the same content as a small paper made of several files (so the paper-wide Comments panel and Outline have something to show), with `\cmt{...}{...}` comments. Packages limited to `amsmath`, `graphicx`, `hyperref`, so it builds on any TeX installation.
- `docs/sample/figures/magnetisation.png`: one small figure (a hand-written SVG curve rendered once to PNG with the browser already used by the checks; no plotting package).
- `docs/sample/plot.py`: a ten-line script, so that the link in `notes.md` leads somewhere.

No real names, data or paths in any of it.

### 2. A script that takes the screenshots, `checks/browser/screenshots.mjs`

Reproducible, so the pictures can be regenerated when the look changes.
It reuses `checks/browser/lib.mjs` (own server, own state folder, nothing of the user's touched) and the pinned WebKit, the engine of Safari.

- Copies `docs/sample/` to the run's temp folder and opens the copy: the repo files are never modified.
- Fixed window (1280 x 760, 2x sharpness), fixed layout, waits for math and PDF pages to be drawn.
- Shows a neutral folder in the toolbar (`~/papers/ising/`) instead of the temp path, which holds a machine-specific name.
- Writes PNG files to `docs/images/`; skips the LaTeX pictures, and says so, when TeX is not installed.

| Picture | Shows |
|---|---|
| `hero-light.png`, `hero-dark.png` | the LaTeX paper: source with comment chips on the left, the built PDF with the comments as notes beside the page on the right |
| `comment-box.png` (cropped) | text selected, the comment box open: the core gesture |
| `markdown.png` | Markdown source beside its typeset preview: math, table, picture |
| `paper.png` | the whole-paper view: outline on the left, comments of every file on the right |

The README shows the dark hero to visitors whose GitHub is dark (`<picture>` with `prefers-color-scheme`).
Size budget: under 600 kB per picture, about 2.5 MB in all; if a picture is larger, it is taken at 1.5x.

### 3. README as a landing page

Top to bottom:

1. Name, and one line: "Comment on your draft the way you would on paper. Your AI agent reads the comments from the file."
2. The hero picture.
3. Three plain facts: runs locally as a browser tab, nothing leaves the machine; LaTeX and Markdown; comments are ordinary text in the file.
4. **How it works**, three steps:
   - select, `Cmd-K`, type (`comment-box.png`);
   - the comment is in the file (the two existing syntax snippets);
   - the agent reads it: `txted comments paper.md` with its real JSON output, and a three-line example of what to ask an agent, linking to `docs/comment-format.md`.
5. **What else it does**, short, with `markdown.png` and `paper.png`: live Markdown preview; the real PDF for LaTeX, built on save, click to jump both ways, comments as notes beside the pages; unsaved work never lost (drafts, history); light and dark.
6. **Try it**: the existing three install steps, then `txted docs/sample/notes.md`.
7. Requirements table, Feedback, Dependencies (kept in the README: `test/dependencies.test.js` reads it there), License.
8. A line to the manual for everything else.

Tone: plain statements, no superlatives, no emojis; each claim is something the checks cover.

### 4. The reference moves to `docs/manual.md`

Moved unchanged from the README: Use (keys table), both Preview sections, Sidebar, Layout and theme, Side panels, Comments and agents, Saving and versions, Settings, Troubleshooting, Update, Uninstall, Development, Limits.
Nothing is deleted; links between the two files are updated.

### 5. Pointers updated

- `AGENTS.md`: "User documentation" row names `README.md` (overview) and `docs/manual.md` (reference); README changes for what users see now go to the manual.
- `docs/dev/CODEMAP.md`: `docs/sample/`, `docs/images/`, `docs/manual.md`, `screenshots.mjs`.
- `checks/browser/README.md`: how to regenerate the pictures.
- `docs/dev/AGENT_NOTES.md`: one decision row (landing page, pictures generated by script from the sample).

## Files

| File | Change |
|---|---|
| `README.md` | rewritten |
| `docs/manual.md` | new, from the moved sections |
| `docs/sample/**` | new: `notes.md`, `plot.py`, `figures/magnetisation.png`, `paper/main.tex`, `paper/sections/*.tex` |
| `docs/images/*.png` | new, generated |
| `checks/browser/screenshots.mjs` | new |
| `checks/browser/README.md`, `AGENTS.md`, `docs/dev/CODEMAP.md`, `docs/dev/AGENT_NOTES.md` | small updates |

No change to `src/`, `server/`, `bin/` or `package.json`; no new package.

## Steps

0. Copy this plan to `docs/plans/readme-landing-page.md` (plans live with the project).
1. In the separate working copy (reset to `main`): write the sample paper; open both forms in txted and confirm they render and the LaTeX one builds.
2. Write `screenshots.mjs`; generate the pictures; look at each one.
3. Move the reference sections to `docs/manual.md`; write the new README around the pictures.
4. Update the pointers.
5. Verify (below), then apply to the project folder.
6. Commit and push only on the owner's word.

## Verification

- **Pictures:** open each PNG and check it is sharp, complete (math and PDF drawn, no half-loaded pane), and shows no personal or machine-specific string (toolbar path, file names). Check sizes against the budget.
- **Reproducible:** run `node checks/browser/screenshots.mjs` twice; the second run must give the same pictures.
- **Sample:** `txted docs/sample/notes.md` shows the picture, the link to `plot.py` opens it, `txted comments docs/sample/notes.md` lists the comments; the LaTeX sample builds to a PDF with notes beside the pages.
- **Links:** every relative link and image path in `README.md` and `docs/manual.md` points to a file that exists (a small one-off script), and every section that was in the README is in one of the two files.
- **Nothing broken:** `npm run check` (299 unit tests, including the one that reads the Dependencies section of the README), and `node checks/browser/run.mjs` in both engines.
- **Publication audit** (`prepublish_audit.py`) on the result: no personal strings, no placeholders.
- **On GitHub, after the push:** view the repository page in light and in dark mode and confirm the pictures load and the right hero shows.
