# Leight

[![Download the latest .deb](https://img.shields.io/github/v/release/pablodt00/leight-ide?label=Download%20.deb&logo=linux&style=for-the-badge)](https://github.com/pablodt00/leight-ide/releases/latest)

The light IDE for code agents. A small Linux desktop app that puts [Claude Code](https://claude.com/claude-code) in a terminal as the main screen, with a live diff of what it changed, a simple editor and Git tools.

> Status: first version, untested by anyone but its author. Expect rough edges.

## Download

Get the latest `.deb` from the [Releases page](https://github.com/pablodt00/leight-ide/releases/latest) and install it:

```sh
sudo apt install ./leight-ide_*_amd64.deb
```

Then start Leight from your app menu, or run `leight-ide`. Each release also has a `SHA256SUMS` file to check the download.

Leight needs `git` and `claude` (Claude Code), installed and signed in by you. Leight does not bundle it.

## Run from source

You need Ubuntu 24.04 or another recent Linux, Node.js 22 or newer, `git`, and the tools to build native modules (`sudo apt install build-essential python3`).

```sh
git clone https://github.com/pablodt00/leight-ide.git
cd leight-ide
npm ci
```

Electron's sandbox helper must be owned by root. Run this once, and again after every `npm ci` or Electron upgrade:

```sh
sudo chown root:root node_modules/electron/dist/chrome-sandbox
sudo chmod 4755 node_modules/electron/dist/chrome-sandbox
```

Leight never runs with `--no-sandbox`. Then:

```sh
npm run dev      # opens the app
npm run check    # lint, format, typecheck, tests, build
npm run test:e2e # opens the app with a fake claude
npm run measure  # memory and CPU of the running app
npm run dist     # builds the .deb into release/
```

The product spec is in [docs/SPEC.md](docs/SPEC.md), the screens in `docs/design/`, and the verified Claude Code CLI behavior in [docs/AGENTS-CLI.md](docs/AGENTS-CLI.md).

## How it works

- Each session is a real `claude` process in a terminal. Leight passes hooks and a status line with `--settings` for that launch only, so your own Claude config is never edited.
- A second session in the same repo, and each side of an agent duel, runs in its own Git worktree under `~/.local/share/leight/worktrees`. Closing a session never deletes its worktree.
- Second opinion and commit or PR text run `claude -p` with the write tools removed by CLI flags. See [docs/AGENTS-CLI.md](docs/AGENTS-CLI.md).
- Open a folder that holds several repositories and choose "Work in all": Claude runs in that folder, Changes lists every repo with paths like `api/src/x.ts`, and a repository picker in the header sets which one Git and branches act on. The agent duel needs a single repository.
- New session can start from a template (built-in ones such as Review PR or Fix CI, or your own from Settings, with `{{placeholders}}` to fill in).
- New session can start with skills (sent as slash commands before your prompt), and Settings has standing instructions added to every session's system prompt and first prompt, globally or per project.
- Theme follows the system; Settings can force Light or Dark. The editor follows it live. In the editor, arrow keys move between open tabs.
- Pull requests use the GitHub CLI (`gh`, run `gh auth login` once): open a PR from the Git view, check its CI and review comments, and send failing checks or comments to the session to fix.
- The sessions list shows each session's state and Claude's own cost estimate. A desktop notification tells you when a session finishes or needs you while Leight is in the background (Settings, Notifications).
- Generated commit and PR text is passed through a "humanizer" skill if you have one installed (Settings, Polish generated text).
- One Leight window at a time. Closing it with unsaved editor tabs asks first. The `.deb` sets up Electron's sandbox helper; Leight refuses to start with `--no-sandbox`.
- Rendering is in software to save memory. Set `LEIGHT_GPU=1` to turn hardware acceleration back on.

## Privacy

Leight has no telemetry and makes no network calls of its own.

## Not affiliated

Leight is an independent project. It is not affiliated with, endorsed by or sponsored by Anthropic or OpenAI. "Claude" and "Claude Code" are trademarks of Anthropic.

## Licence

MIT, see [LICENSE](LICENSE).
