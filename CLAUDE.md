# Leight

"The light IDE for code agents." A small Ubuntu/Linux desktop app around Claude Code running in a terminal (Codex later), with diffs, a simple editor and Git tools.

- Source of truth: `docs/SPEC.md`. Screens: `docs/design/screens/`. Exact CSS: `docs/design/html/`.
- Explain decisions briefly and in plain English.
- Work one milestone at a time (SPEC §12). At the end of each: run the checks, say what was built, how to try it, what to read in the code, then stop and wait.
- Build the smallest thing that meets the milestone. No feature that is not in the spec. Ask before adding a dependency.
- Never invent CLI flags, hook names or output formats of `claude` or `codex`. Check `--help` and current docs first.
- Never delete or overwrite user work without an explicit confirmation in the UI.
- Public repo: no secrets, tokens, real terminal logs or personal paths in commits.

## Working in this repo

- Check everything with `npm run check` (lint, format, typecheck, tests, build). It must pass before a milestone is done.
- Layout: `src/main` (Electron main: PTYs, Git, files, adapters), `src/preload` (typed `contextBridge` API), `src/renderer/src` (Preact UI only), `tests/` (Vitest, `tests/**/*.test.ts`).
- The renderer never touches Node, the filesystem or Git. It calls the preload API; main validates every argument.
- Preact uses `jsxImportSource: preact` in `tsconfig.web.json`; there is no Vite plugin for it.
- Design values live as CSS variables in `src/renderer/src/styles.css`; take new values from `docs/SPEC.md` §5 and `docs/design/html/`.
- `docs/AGENTS-CLI.md` lists what is verified about the `claude` CLI and what is still to be confirmed by running it. Update it when a check is done.
- Tests never call the real `claude`; use a fake CLI.
