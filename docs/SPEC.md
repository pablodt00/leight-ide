# Leight: product and technical spec

## 1. Goal

A very simple, straightforward IDE for Ubuntu (other Linux later) where code agents running in a terminal are the main screen. It is light on resources, and it lets the user review, edit and commit what the agents changed.

Agents in scope: **Claude Code** and **Codex**, installed and signed in by the user. Leight bundles neither.

Out of scope: per-file accept/revert, plugins, LSP/autocomplete, debugger, other agents, cloud sync, accounts, telemetry.

## 2. Stack

- Electron + TypeScript (strict). Build with electron-vite.
- Renderer UI: Preact + plain CSS with variables. No component library.
- Terminal: xterm.js + node-pty.
- Editor and diff: CodeMirror 6 + `@codemirror/merge` (not Monaco: weight). Load it only when first opened.
- Git: call the system `git` with `execFile` and argument arrays. No Git library, no shell strings.
- Packaging: electron-builder, `.deb` only. No AppImage: Ubuntu blocks Electron's sandbox there, and Leight never runs without it.
- Licence: MIT.

Preact and electron-vite are proposals; raise it in M0 if something simpler fits.

## 2b. First version: Claude Code only

The first version supports Claude Code only. This section overrides every mention of Codex below and in the screens.

- Build only the Claude adapter. Keep the adapter interface so Codex can be added later; write no Codex code.
- Hide the Claude/Codex pickers and the Subscriptions setting while there is one agent.
- Agent duel: two Claude runs with separate worktrees, the opponent set to a model in Settings (verify the model flag). Second opinion: a fresh read-only Claude run, with its own model setting.

## 3. Architecture

- **Main process:** PTYs, Git, file watching, agent adapters, storage, child processes.
- **Preload:** a small typed API through `contextBridge`.
- **Renderer:** UI only. `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, strict CSP, no remote content.
- Validate every IPC argument in main. File reads and writes must resolve (symlinks included) inside the open project or its worktrees.
- **Agent adapter** (one per agent): `detect()`, `start(session)`, `resumeCommand(session)`, `runHeadless(prompt, {readOnly})`, `events` (working, waiting, idle), `contextUsage()` (may return null). The core never branches on agent names.

## 4. Layout (see screens 1-7)

- **Header:** logo + "Leight", view switch Agent / Editor / Git (Ctrl+1/2/3), project name + branch, command search (Ctrl+Shift+P).
- **Left rail:** New session; Active sessions (title, agent, state dot); Saved sessions; Settings at the bottom.
- **Main:** flush panels separated by 1px rules.
- **Status bar:** commits to push, files changed, context use, who is waiting.
- App shortcuts must not steal keys the terminal needs (Ctrl+C, Ctrl+R, Ctrl+K...). Check Ctrl+1/2/3 and Ctrl+Shift+P inside xterm.

## 5. Design tokens

Flush panels separated by 1px rules, near-square corners, no shadows except menus and dialogs. The theme follows the system (light or dark) unless the user picks Light or Dark in Settings. Tokens are in `styles.css`.

| Token                              | Light                       | Dark                        |
| ---------------------------------- | --------------------------- | --------------------------- |
| bg / header / footer               | #fbfaf7                     | #0e0f11                     |
| rail                               | #f4f2ed                     | #121316                     |
| panel                              | #fdfcfa                     | #141518                     |
| selected                           | #ebe8e0                     | #1b1d22                     |
| line                               | #d8d3c8                     | #2a2c31                     |
| ink (strong rules, primary button) | #1c1b19                     | #ecebe7                     |
| text                               | #1c1b19                     | #ecebe7                     |
| muted                              | #625e55                     | #9a9ca3                     |
| accent (ink blue)                  | #1f3a5f                     | #9db4e0                     |
| ok / warn / bad                    | #2f6b3f / #8a6414 / #a8362b | #86c797 / #d9b56c / #e58a8a |
| added / removed line               | #e7f1e3 / #f6e3df           | #14261a / #2b1618           |

Radius: 2px on buttons, fields, cards and chips; panels 0. Headings in Newsreader, UI text 13px Inter, code 12.5px IBM Plex Mono (all OFL, bundled from the @fontsource packages; each font is named in `styles.css`, `Terminal.tsx` and `main.tsx`). Tabs are underlined, status markers are 7px squares, the primary button is solid ink. Icons: inline SVG, 1.5px stroke, no emoji. Logo: option C, an L drawn as two rules with a cursor block, in `assets/icon.svg`.

Not designed yet, so design them in the same language and show them to the maintainer: hover, keyboard focus, disabled, loading, empty (no project, no sessions, no changes), errors (agent not installed, not signed in, not a Git repo, Git failure), confirm dialogs, narrow window.

The text and data in the screens are invented examples. The terminal area is the real agent TUI: do not redraw or imitate the agent's messages.

## 6. Features

### 6.1 Projects and sessions

- Open a folder (must be a Git repo, otherwise offer `git init`).
- New session (screen 2): first prompt, agent (Claude/Codex), one checkbox "Agent duel" showing the opponent from Settings. Ctrl+Enter starts. The title starts as the first line of the prompt, then switches to the one Claude generates for the session (the status line's `session_name`) unless the user renamed it.
- Several sessions can run at once. Two sessions writing to the same repo use separate Git worktrees; tell the user where each one is.
- State dot: waiting (warn), working (ok), idle (muted). Detect with the agent's hooks or notify mechanism, passed at launch. Do not edit the user's global agent config.
- Each session row also shows Claude's own cost estimate (`cost.total_cost_usd` from the status line, shown as `~$0.42`), hidden until reported and never computed by Leight. A desktop notification is sent when a session finishes (working to idle) or starts waiting for you, only while Leight is not the focused window. Settings has an On/Off switch (default On). Not built: a "tests failing" status, because no hook reports test results and Leight must not guess one.

### 6.2 Changes and diff (screen 1)

- Changed files with status and +/- counts, updated by file watching (no polling; ignore `.git` and `node_modules`, respect `.gitignore`).
- Click a file for its diff against HEAD (for a worktree session, against its starting commit).
- Handle new, deleted, renamed, binary and very large files.
- Review comments: a "+" on each code line opens a note box. Notes are kept in the panel (not saved to disk); "Send to agent" types them all as one message (file, line, code, comment) into the session's terminal without pressing Enter. Not offered in duel diffs.

### 6.3 Editor (screen 7)

- File tree, tabs (arrow keys, Home and End move between them), syntax highlighting that follows the theme live, save with Ctrl+S, "Show diff".
- If a file with unsaved edits changes on disk, never overwrite: show both and let the user choose.

### 6.4 Git and commit/PR text (screen 5)

- Stage/unstage, commit, pull, push, current branch. No force push.
- "Generate message" and "Generate description" run the session's agent headless with the diff and the user's format. The result is editable; nothing is committed or published automatically. "Copy" copies the PR text.
- Formats, first match wins: the user's own per-project format in Leight's config folder (`~/.config/leight/projects/<name>-<hash>/commit.md` and `pr.md`, so nothing has to be ignored in the repo); a format the repository ships (`.leight/commit.md`, `.leight/pr.md`, and for pull requests the repo's own `pull_request_template.md` in `.github/`, the root or `docs/`); the user's global one in `~/.config/leight/commit.md` and `pr.md`; a built-in default. `{branch}` is replaced.
- **Pull request flow** goes through the GitHub CLI (`gh`), which already holds the sign-in; Leight stores no token. "Open PR" asks for confirmation, then runs `gh pr create` with the description (first line = title) for the already-pushed branch. "Check PR" / "Refresh" reads the branch's PR with `gh pr view` and shows its checks, review state and comments (including inline ones). "Send failing checks to session" and "Send comments to session" type a prompt into the selected session's terminal without pressing Enter, so the person reads it first. Nothing is polled; no merge, approve or comment from the app.
- Before sending a diff to any agent, scan it for likely secrets and ask if any are found.

### 6.5 Saved sessions

- "Save session" stores title, agent, branch, worktree, the agent's session id and date in `~/.config/leight/sessions.json` (mode 0600, atomic writes).
- The rail shows the resume command (`claude --resume ...`, `codex resume ...`), Resume and Copy command. Verify both syntaxes and how to get the session id.

### 6.6 Second opinion (screen 4)

- One click, no dialog: the reviewer set in Settings (default: the other agent) reviews the session's diff in a fresh, **read-only** headless run. Enforce read-only with the CLI's own flags, not only the prompt.
- Show findings: severity, file and line, text, "Send to <agent>" (types it into the session's terminal for the user to submit) and "Dismiss". If the output cannot be parsed, show it as plain text.
- Disabled while the agent is still working.

### 6.7 Agent duel (screen 3)

- Same prompt to the session agent and the opponent, each in its own worktree from the same HEAD. Warn if the tree is dirty: uncommitted changes are not included.
- Opponent may be the same agent. Uses about twice the usage.
- Each side has its own terminal while running; then diffs side by side with +/- counts and time. Show a test result only if Leight really ran the tests.
- "Keep this one": preview, confirm, apply the winner to the original branch, then remove both worktrees. If applying conflicts, stop and keep both. "Discard both" also confirms.

### 6.8 Command palette (screen 7)

Ctrl+Shift+P. Plain text searches actions, `@` files, `#` sessions; arrows, Enter, Esc. A list of `{name, shortcut, run}` with a small fuzzy filter.

### 6.9 Settings (screen 6)

Set once: subscriptions (Claude, Codex, Both), duel opponent, second opinion reviewer (Claude, Codex, the other one), commit and PR format (Global / This project). With one agent, both features use it in a separate session.

### 6.10 Status bar

Context use: Claude from its status line data; Codex only if a reliable source exists. Hide the meter when unknown; never estimate. Account usage limits (5-hour and 7-day windows) show when the status line carries them.

### 6.11 Added after the first version of this spec

- **Workspaces:** a folder that holds several repositories can be opened as one project ("Work in all"). Claude runs in that folder, Changes lists every repo with paths like `api/src/x.ts`, and a picker in the header sets which repo Git and branches act on. The duel needs a single repository.
- **Skills at session start:** New session has a skill picker. The first chosen skill is sent as a slash command in front of the first prompt; the others are named after it (claude runs every leading slash command with the whole prompt, which sent it once per skill). Defaults are saved globally (`~/.config/leight/skills.json`) or per project.
- **Standing instructions:** text added to every session's system prompt with `--append-system-prompt`, and at the end of the first prompt of each new session, global and per project (`instructions.md` in the same folders), up to 8,000 characters. On resume it is sent again in the system prompt only.
- **Session templates:** named prompts with `{{placeholders}}` that pre-fill New session (`templates.json` in the same global and project folders). A few are built in (Review PR, Fix CI, Fix a bug, Add tests); a template of yours with the same name replaces a built-in one. Start stays disabled until every `{{…}}` has been replaced. Managed in Settings.
- **Polish generated text:** when a skill whose name contains "humanizer" is installed, generated commit and PR text is passed through it. Setting: Auto or Off.
- **Duel, combine:** besides "Keep this one", a new session can read both sides' patches and combine them.

## 7. Performance budgets (targets, not yet measured)

- App memory under 300 MB (PSS) with 3 sessions, agents excluded.
- About 0% CPU when idle. Window usable in under 1 s.
- Limit terminal scrollback (5,000 lines), lazy-load the editor, dispose hidden views.
- Add `scripts/measure.sh` in M1 and report the numbers at every milestone. If a budget is missed, say so.

## 8. Security and privacy

- No telemetry and no network calls of its own.
- Project files are untrusted: never execute anything from a repo, and disable Git hooks only where Leight's read operations would trigger repo-configured programs (check `core.fsmonitor`, external diff, textconv).
- Do not store terminal output to disk by default.
- The app refuses to start with `--no-sandbox`, denies every web permission request (camera, notifications, clipboard reads...), and allows one instance per config folder so two windows never write the same `sessions.json`.
- A damaged `sessions.json` is moved aside (`sessions.json.broken-<time>`), never overwritten. Saves are serialized.
- Temp folders carry the pid of the Leight that made them; at start, those of processes that are gone are removed.
- Closing the window with unsaved editor tabs asks first.

## 9. Testing

Unit tests (Vitest) for Git parsing, path confinement, templates, secret scan, adapters (with fake CLIs) and worktree apply/remove against temporary repos. One Playwright smoke test that opens the app. Never call the real paid agents in CI.

## 10. Packaging and release

- `.deb` built by GitHub Actions on `v*` tags, attached to a GitHub Release with `SHA256SUMS`. Pushing a tag to a release already made in the GitHub UI adds the files to it.
- Test on a clean Ubuntu, Wayland and X11, and HiDPI. The `.deb` installs `chrome-sandbox` setuid root (`build/after-install.sh`), which is why there is no AppImage: Ubuntu blocks Electron's sandbox in AppImages, and Leight never ships `--no-sandbox`.
- README: what it is, screenshot, install, requirements (git, claude), note that it is not affiliated with Anthropic or OpenAI.

## 11. Name

Leight (light + weight). Package `leight-ide`. Not trademark-checked yet.

## 12. Milestones (stop after each)

| #   | Build                                                    | Done when                                            |
| --- | -------------------------------------------------------- | ---------------------------------------------------- |
| M0  | Scaffold, lint, tests, CI, MIT, README                   | `npm run dev` opens an empty themed window; CI green |
| M1  | Window with a shell terminal, secure IPC, measure script | vim and Ctrl+C work, resize works, numbers reported  |
| M2  | Sessions with claude, rail, states                       | two sessions run at once; waiting state shows        |
| M3  | Changed files and diff                                   | updates live when the agent edits                    |
| M4  | Editor                                                   | save works; disk conflicts never lose edits          |
| M5  | Git view, commit/PR generation, formats                  | a real commit from the app on a test repo            |
| M6  | Palette, status bar, saved sessions                      | resume works after restarting the app                |
| M7  | Second opinion                                           | reviewer cannot modify files (tested)                |
| M8  | Agent duel                                               | keep/discard never loses work (tested)               |
| M9  | Settings polish, packaging, release                      | `.deb` installs and runs on clean Ubuntu             |

Settings needed by an earlier milestone can use a config file until M9.
