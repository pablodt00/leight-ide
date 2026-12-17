# Claude Code CLI: what Leight can rely on

Checked against Claude Code 2.1.321, using `claude --help` and the official docs (code.claude.com/docs: hooks, statusline, headless, cli-reference, sessions, worktrees, permission-modes, tools-reference, env-vars, settings, model-config, terminal-config).

**Status of each claim.** "Docs" means the docs say so and nothing was run. "Local" means `--help` shows it. What has since been confirmed by running the CLI is under "Verified by running"; what is still open is under "Still to confirm by hand", both at the end.

## 1. State detection (working, waiting, idle)

Hooks can be passed per launch with `--settings <file-or-json>`, so the user's global config stays untouched (local help, docs). `--settings` ranks above user, project and local settings. The docs say hooks from different levels add up, but do not say so for `--settings` explicitly. Still to confirm by hand (see the table at the end).

| State                | Hook event                                                                         |
| -------------------- | ---------------------------------------------------------------------------------- |
| working              | `UserPromptSubmit`, `PreToolUse`, `PostToolUse`                                    |
| waiting (permission) | `PermissionRequest`, or `Notification` with `notification_type: permission_prompt` |
| waiting (other)      | `Notification` with `elicitation_dialog`, `agent_needs_input`                      |
| idle (turn done)     | `Stop`, or `Notification` with `idle_prompt`                                       |

- Every hook receives JSON on stdin: `session_id`, `transcript_path`, `cwd`, `permission_mode`, `hook_event_name`.
- A command hook can write to a file or Unix socket, or use an `http` hook that POSTs the same JSON to a URL. Leight uses files: each hook writes a small JSON file into a private temp folder (the spool) that main watches. No network.
- Hooks from `--settings` do not run with `--bare`. Leight must not pass `--bare` to interactive sessions.
- Without `--bare`, `claude -p` runs hooks from a project's `.claude/settings.json` even in an untrusted folder. Project files are untrusted (SPEC §8), so headless runs need a plan for this (see "Risks").

Not possible or not documented:

- No dedicated event for "Claude asked a question" (AskUserQuestion). `PreToolUse` with matcher `AskUserQuestion` is a guess to test.
- The terminal protocol OSC 7501 (working/waiting/done) exists but its byte format is not in the docs. Do not depend on it.

## 2. Context usage

The status line is a command that receives JSON on stdin after each assistant message (debounced 300 ms). Relevant fields:

- `context_window.used_percentage`, `context_window.context_window_size`, `context_window.total_input_tokens`
- `model.id`, `session_id`, `cost.total_cost_usd` (client-side estimate)

Caveats:

- With auto-compact on, `used_percentage` is relative to the auto-compact window, not the full window. The full-window figure is `total_input_tokens * 100 / context_window_size`. Pick one and label it.
- Fields can be null before the first API response. The spec rule applies: hide the meter when unknown.
- Whether `statusLine` can be set through `--settings` is not stated. Still to confirm by hand. If it cannot, context use is unavailable without editing user config, and the meter stays hidden.
- The status line stays blank until the user accepts the folder trust dialog.
- Other sources (transcript JSONL, `/context`) are internal or approximate. Do not use them.

## 3. Sessions and resume

- Claude names an interactive session itself about 3 s after the first prompt and reports it as `session_name` on the status line (verified with the real CLI). Leight does not pass `--name`, so that field is the generated title. The terminal title (OSC 0) carries the same text with a spinner glyph in front, so prefer the status line.

- Start with a chosen id: `--session-id <uuid>` (must be a valid UUID). Leight can generate the id itself, so it does not have to scrape it.
- Resume: `claude --resume <id>` (also accepts a name). `--continue` is only for the latest session in the current folder.
- `--resume <id>` searches the current project and its git worktrees first, then all projects. If the worktree is gone, it resumes in the current folder.
- Transcripts live in `~/.claude/projects/<cwd-with-non-alphanumerics-as--->/<id>.jsonl`. The format is internal. Leight never parses it.
- `--name <name>` sets a display name. `--fork-session` gives a new id on resume.
- Two processes resuming one session write to the same transcript and can lose messages. Leight must block a second resume of a running session, or fork.
- Resume does not restore `--settings`, `--tools`, `--add-dir` or MCP config. Pass them again. It does replay the recorded system prompt, see "Verified by running (2.1.351)".

## 4. Headless runs

`claude -p "<prompt>" --output-format json` prints one JSON object. Documented fields: `result`, `session_id`, `total_cost_usd`, `usage`, `modelUsage`, `structured_output` (with `--json-schema`). `is_error`, `num_turns` and `duration_ms` are not in the docs but appear in real output (see "Verified by running"). Parse defensively.

- `--json-schema '<schema>'` gives validated output in `structured_output`. Useful for second-opinion findings (severity, file, line, text). The field is missing if the run declined, so keep the plain-text fallback.
- `--max-budget-usd <n>` caps spend (client-side estimate, can overshoot).
- `--no-session-persistence` stops the run being saved or resumed (print mode only).
- Exit: 0 on success, non-zero on failure. No numeric table. SIGTERM gives 143.
- The workspace trust dialog is skipped in `-p`. Only run it in folders the user opened in Leight.

## 5. Read-only runs (second opinion)

Strongest documented combination (verified, see "Verified by running"):

```
claude -p "<prompt>" --tools "Read,Grep,Glob" --disallowedTools "mcp__*" \
  --strict-mcp-config --restricted --permission-mode dontAsk \
  --permission-prompts none --no-session-persistence --output-format json
```

- `--tools` restricts the built-in tools to the ones named, so Bash, Edit and Write are not offered. It does not cover MCP tools, hence `--disallowedTools "mcp__*"` and `--strict-mcp-config`.
- `--restricted` removes code-running tools, ignores user, project and local settings (so repo hooks cannot run), and confines file tools to the working folders. It does not remove Edit or Write by itself, so `--tools` is the real guard.
- `--permission-mode plan` is not a guarantee: the docs say a shell command during planning can change files. Do not use plan mode as the safety.
- `--allowedTools` pre-approves, it does not restrict. Do not use it for this.
- The test for M7: confirm the tool list in `stream-json` `system/init`, then ask the run to write a file and check that nothing changes on disk.

## 6. Models

`--model` takes an alias (`default`, `best`, `fable`, `sonnet`, `opus`, `haiku`, `opusplan`, plus `[1m]` variants) or a full model id. Aliases move over time. Settings should store whatever the user picks as text and pass it through. It applies to the current process only, so a duel opponent or reviewer is just another process with its own `--model`. A resumed session keeps its saved model unless `--model` is passed.

## 7. Worktrees

- `claude --worktree <name>` makes `<repo>/.claude/worktrees/<name>` on branch `worktree-<name>`, branched from the default branch (not necessarily the current HEAD, unless `worktree.baseRef` is `head`). The duel needs both sides to start from the same HEAD, and the spec wants worktree locations Leight controls. So Leight creates worktrees itself with `git worktree add <path> -b <branch> <HEAD>` and launches claude inside. Manual worktrees skip `.worktreeinclude` and claude's isolation checks, which is acceptable.
- Sessions in a worktree resume from the main checkout with `claude --resume <id>` (docs).

## 8. Running inside a PTY

- First interactive run in a folder shows a trust dialog. No flag or env var pre-accepts it. The user answers it in the terminal. Hooks and the status line do not work until then.
- Env vars that exist: `DISABLE_AUTOUPDATER=1` (stops background updates), `DISABLE_TELEMETRY`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` (any non-empty value, including `0`, turns it on). Leight should not set these on the user's behalf. Leight sends no telemetry itself, and the agent's behavior is the user's choice.
- `CLAUDE_CONFIG_DIR` moves the whole config root. Do not use it: it would break the user's sign-in.
- `TERM`: not documented. Use `xterm-256color` (what xterm.js emulates) and test.

## Summary of what is NOT possible

- Pre-accepting folder trust.
- A guaranteed "waiting for a question" event.
- Context usage without the status line.
- A numeric exit-code table, or the full result schema.
- Plan mode as a read-only guarantee.
- A Leight-controlled base commit with `--worktree` (hence our own `git worktree add`).

## Verified by running (Claude Code 2.1.321)

- Read-only: `claude -p --tools "Read,Grep,Glob" --disallowedTools "mcp__*" --strict-mcp-config --restricted --permission-mode dontAsk --permission-prompts none --no-session-persistence --output-format json`, asked to create files with any tool and with a shell `touch`, created nothing.
- The prompt can come from stdin (a diff does not fit in one argument).
- JSON result keys include `result`, `is_error`, `subtype` (`success`), `num_turns`, `session_id`, `total_cost_usd`, `structured_output`, `permission_denials`, `duration_ms`.
- `--json-schema` fills `structured_output` with the object. `result` then holds the same JSON as text.
- `--tools ""` works for text-only runs (commit and PR text).
- Hooks, `statusLine` through `--settings`, `--session-id` and the PTY flow: exercised with a fake CLI only (tests and the Playwright test), not with the real interactive Claude. Confirm by hand on a throwaway repo: the state dot should go waiting on a permission prompt, and the context meter should appear after the first reply.

## Verified by running (Claude Code 2.1.351)

Run in a PTY against a local stand-in for the API (`ANTHROPIC_BASE_URL`), reading the request bodies the CLI sent.

- `--append-system-prompt <text>` in an interactive session: the text is the last part of the `system` field of the first request. Text starting with `-` (a bullet list) is taken as the value, not as a flag.
- `--system-prompt-snapshot` (default `on`, added in 2.1.257): the system prompt is recorded on the first request and replayed on every later request and on `--resume`. A `--resume` with a different `--append-system-prompt` still sends the old text. With `--system-prompt-snapshot off` the resumed request carries the new text. Leight passes `off` on resume when the CLI is 2.1.257 or newer.

## Still to confirm by hand

| What                                                      | How                                 |
| --------------------------------------------------------- | ----------------------------------- |
| `--settings` hooks fire next to the user's own hooks      | run a session, watch the state dot  |
| `statusLine` through `--settings` fills the context meter | meter appears after the first reply |
| AskUserQuestion shows "waiting"                           | ask Claude to ask you a question    |
| `--resume` inside a worktree after restarting Leight      | save a session, restart, resume     |

## Risks to design around

- Repo-defined hooks run in `-p` mode. For headless runs Leight uses `--restricted` (second opinion) or `--setting-sources user` (message generation) so a hostile repo cannot run code during generation. Test this.
- Tokens: every headless check in the table above costs a little usage. Run them on a throwaway repo.
