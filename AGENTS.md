# txted: agent instructions

Small Markdown/LaTeX editor with inline, agent-readable comments.
Plan: `docs/plans/txted-v1.md`.
Working log: `docs/dev/AGENT_NOTES.md`.
Code map: `docs/dev/CODEMAP.md`.

## Commands

| Task | Command |
|---|---|
| Install build dependencies | `npm install` |
| Build the browser bundle | `npm run build` |
| Rebuild on change | `npm run dev` |
| Run tests | `npm test` |

## Rules

- Plain JavaScript ES modules; no framework, no TypeScript.
- The server (`server/`) and CLI (`bin/`) use Node built-ins only.
- `src/comments.js` and `src/filetypes.js` must stay free of DOM and CodeMirror imports; the CLI imports them.
- Fail early and loud: no silent fallbacks, no empty `catch`.
- Runtime state lives in `~/.txted/` (override with `TXTED_HOME`), never inside the project folder.
- `node_modules/` is marked as not synced by Dropbox (`com.apple.fileprovider.ignore#P`); keep it that way after a reinstall.
- No provider-specific folders (`.claude/`, `.codex/`, ...) for project knowledge.
