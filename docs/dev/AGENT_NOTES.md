# Agent notes

Working log for txted. Append; do not rewrite other sessions' entries.

## 2026-11-28: v1 built

### State

- All six steps of `docs/plans/txted-v1.md` are implemented and committed.
- Unit tests pass (`npm test`).
- Browser behaviour was checked with a headless Chromium driven by throwaway scripts kept outside the repository; they are not part of the project.

### Not verified

- Opening a file from Finder through `Txted.app` end to end.
  The app builds, is signed, declares its file types and starts `txted` with the right path, but macOS then waits for the user to allow access to the Dropbox folder, which cannot be answered from an agent session.
- Linux: nothing was run there. The CLI uses `xdg-open`; there is no `.desktop` launcher yet.
- Safari and Firefox: only Chromium was driven.

### Decisions that differ from the plan

| Plan | Built | Why |
|---|---|---|
| `dist/` tracked in git | untracked | A bundle of about 1 MB would change with every commit; the CLI reports a missing or stale bundle instead. |
| Raw toggle on `Mod-Shift-r` | `Mod-Shift-e` | `Mod-Shift-r` is the browser's hard reload. |
| LaTeX category as `\cmt[fix]{..}{..}` | `\cmt{..}{fix: ..}` | Same `tag:` prefix in every file type, so a syntax is three delimiters. Flagged in the plan before approval. |
| Snapshot files named `<timestamp>.<ext>` | `<timestamp>` only | The id doubles as the file name and is validated by one pattern. |
| not in plan | `src/commands.js`, `src/settings.js`, `src/dom.js` | Keeps each file to one job. |
| not in plan | LaTeX selections with an odd number of `$` are refused | A browser check produced `\cmt{... $H_0}{...}$`, which does not compile. |
| not in plan | CLI restarts a server older than the code on disk | A stale background server served an old default config during testing and cost a debugging round. |

### Gotchas found while building

- CodeMirror merges programmatic changes made within 500 ms into one undo step. A snapshot restore right after a save was undone together with the previous edit. Fix: `isolateHistory.of('full')` on every programmatic change.
- An opaque `.cm-activeLine` background hides the selection, which CodeMirror draws behind the text. Keep it translucent.
- Markdown mode styles `[[...]]` as a link; `style.css` resets that inside comments.
- `display alert ... message` makes `message` unusable as an AppleScript variable name.
- A process started by a Finder-launched app blocks in `read()` on files under `~/Library/CloudStorage` until the user answers the macOS access prompt.
- `fetch` in Node refuses to set `Host`; the Host-check test uses `http.get`.

### Ideas for later

- Render pane (markdown-it + KaTeX; `latexmk` + PDF view).
- Teach `/rewrite` to skip `?:` and `note:` comments, and to accept `}}` inside the commented text.
- `.desktop` launcher for Linux.
- Dark theme, Vim keys, quick-open for multi-file papers.
- Keep the browser check scripts in the repository if a browser automation dependency becomes acceptable.
