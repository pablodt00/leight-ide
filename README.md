# Leight

The light IDE for code agents. A small Linux desktop app that puts [Claude Code](https://claude.com/claude-code) in a terminal as the main screen, with a live diff of what it changed, a simple editor and Git tools.

> Status: first version, untested by anyone but its author. Expect rough edges.

## Requirements

- Ubuntu 24.04 or another recent Linux
- Node.js 22 or newer (to build from source)
- `git`
- `claude` (Claude Code), installed and signed in by you. Leight does not bundle it.

## Develop

```sh
npm ci
npm run dev      # opens the app
npm run check    # lint, format, typecheck, tests, build
npm run test:e2e # opens the app with a fake claude
npm run measure  # memory and CPU of the running app
```

### First run on Ubuntu (sandbox)

Electron's sandbox helper must be owned by root. Run this once, and again after every `npm ci` or Electron upgrade:

```sh
sudo chown root:root node_modules/electron/dist/chrome-sandbox
sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
```

Leight never runs with `--no-sandbox`.

The product spec is in [docs/SPEC.md](docs/SPEC.md), the screens in `docs/design/`, and the verified Claude Code CLI behavior in [docs/AGENTS-CLI.md](docs/AGENTS-CLI.md).

## How it works

- Each session is a real `claude` process in a terminal. Leight passes hooks and a status line with `--settings` for that launch only, so your own Claude config is never edited.
- A second session in the same repo, and each side of an agent duel, runs in its own Git worktree under `~/.local/share/leight/worktrees`. Closing a session never deletes its worktree.
- Second opinion and commit or PR text run `claude -p` with the write tools removed by CLI flags. See [docs/AGENTS-CLI.md](docs/AGENTS-CLI.md).
- Open a folder that holds several repositories and choose "Work in all": Claude runs in that folder, Changes lists every repo with paths like `api/src/x.ts`, and a repository picker in the header sets which one Git and branches act on. The agent duel needs a single repository.
- Rendering is in software to save memory. Set `LEIGHT_GPU=1` to turn hardware acceleration back on.

## Install

Releases carry a `.deb` and an AppImage. Prefer the `.deb`: it sets up Electron's sandbox helper. On Ubuntu 24.04 the AppImage cannot start its sandbox, because the system blocks unprivileged user namespaces. Leight never ships or uses `--no-sandbox`. Use the `.deb`, or install an AppArmor profile that allows the AppImage.

## Privacy

Leight has no telemetry and makes no network calls of its own.

## Not affiliated

Leight is an independent project. It is not affiliated with, endorsed by or sponsored by Anthropic or OpenAI. "Claude" and "Claude Code" are trademarks of Anthropic.

## Licence

MIT, see [LICENSE](LICENSE).
