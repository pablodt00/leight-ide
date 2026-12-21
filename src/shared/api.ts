// The contract between main (Node) and renderer (UI). Both sides import only types from here.
import type { PrInfo } from './pr'
// Main implements it in src/main/ipc.ts; preload exposes it as window.leight.

export type AgentState = 'working' | 'waiting' | 'idle' | 'exited'

export interface Project {
  root: string
  name: string
  branch: string // of the active repository
  // Set when the folder is not a repository but holds several (a workspace). root is that folder;
  // repo is the one the Git view and the branch menu act on. Paths are then relative to root.
  repos?: string[]
  repo?: string
}

export interface Session {
  id: string // Leight's id, also the Claude session id (we pass --session-id)
  title: string
  agent: 'claude'
  root: string // the repo the user opened
  cwd: string // root, or a worktree path
  branch: string
  worktree: string | null
  baseCommit: string // HEAD when the session started; diffs are taken against it for worktrees
  state: AgentState
  context: number | null // percent of context window used, null when unknown (never estimated)
  tokens?: { used: number; size: number } // behind the percentage, when reported
  cost?: number | null // USD, Claude's own client-side estimate from the status line; never computed here
  startedAt: number
  duelId: string | null
  side: 'a' | 'b' | null
}

// Claude's usage limits (subscription accounts), as the status line reports them.
export interface LimitWindow {
  used: number // percent
  resetsAt: number // epoch seconds
}
export interface Limits {
  fiveHour?: LimitWindow
  sevenDay?: LimitWindow
}

export interface SavedSession {
  id: string
  title: string
  agent: 'claude'
  root: string
  branch: string
  worktree: string | null
  baseCommit?: string // the commit a worktree session started from
  savedAt: number
  resumeCommand: string // e.g. "claude --resume <id>"
}

export type FileStatus = 'M' | 'A' | 'D' | 'R' | '?' | 'U'

export interface ChangedFile {
  path: string
  oldPath?: string
  status: FileStatus
  staged: boolean
  unstaged: boolean
  added: number | null // null for binary
  removed: number | null
}

export interface FileDiff {
  path: string
  patch: string // unified diff text, '' when binary or too large
  binary: boolean
  tooLarge: boolean
}

export interface GitStatus {
  branch: string
  ahead: number
  behind: number
  hasUpstream: boolean
  files: ChangedFile[]
}

export interface Settings {
  duelModel: string // '' means the CLI default
  reviewModel: string
  // Commit and PR text is rewritten with a humanizer skill when one is installed (auto) or left as is.
  polish: 'auto' | 'off'
  // Follow the OS (default) or force light or dark.
  theme: 'system' | 'light' | 'dark'
  // Desktop notification when a session finishes or needs you while Leight is not the focused window.
  notify: boolean
}

export interface Finding {
  severity: 'high' | 'medium' | 'low' | 'check'
  file: string
  line: number | null
  text: string
}

export interface ReviewResult {
  findings: Finding[]
  raw: string // plain text when parsed is false
  parsed: boolean
}

export interface SecretHit {
  line: number
  kind: string
}

// A call that sends a diff to an agent first returns SecretHit[] if it found likely secrets.
// The UI asks the user, then repeats the call with confirmSecrets: true.
export type NeedsConfirm = { secrets: SecretHit[] }

export interface DuelSide {
  session: Session
  files: ChangedFile[]
  added: number
  removed: number
  seconds: number | null // null while still running
}

export interface Duel {
  id: string
  prompt: string
  baseCommit: string
  dirty: boolean // the tree had uncommitted changes that the duel does not include
  a: DuelSide
  b: DuelSide
}

export type Unsub = () => void

export interface LeightApi {
  limits: {
    get(): Promise<Limits | null> // null until a session has reported them (or never, off a subscription)
    onChanged(cb: (l: Limits) => void): Unsub
  }
  app: {
    detectClaude(): Promise<{ installed: boolean; version?: string }>
    copy(text: string): Promise<void>
  }
  project: {
    open(): Promise<Project | { notRepo: true; path: string; repos: string[] } | null> // native folder dialog; null = cancelled; repos = Git repositories found inside a folder that is not one itself
    openPath(path: string): Promise<Project | { notRepo: true }>
    gitInit(path: string): Promise<Project>
    openWorkspace(path: string): Promise<Project> // a folder holding several repos, worked on together
    setRepo(path: string): Promise<Project> // which repo of a workspace Git and branches act on
    current(): Promise<Project | null>
    listFiles(): Promise<string[]> // tracked + untracked, respects .gitignore
  }
  sessions: {
    list(): Promise<Session[]>
    // skills: names like "ponytail:ponytail", typed as /name in front of the first prompt
    create(input: { prompt: string; duel: boolean; skills: string[] }): Promise<Session[]> // 1 session, or 2 for a duel
    rename(id: string, title: string): Promise<void>
    // Starts Claude again, resuming the conversation, in a session whose Claude has exited.
    restart(id: string): Promise<void>
    // Starts a plain shell in the session's folder if none is running. Its terminal id is `${id}:sh`.
    shell(id: string): Promise<void>
    close(id: string): Promise<void>
    write(id: string, data: string): Promise<void> // keystrokes from xterm
    resize(id: string, cols: number, rows: number): Promise<void>
    sendText(id: string, text: string): Promise<void> // types into the terminal, never presses Enter
    buffer(id: string): Promise<string> // recent output so a re-mounted terminal can repaint
    saved(): Promise<SavedSession[]>
    save(id: string): Promise<SavedSession>
    resume(savedId: string): Promise<Session>
    deleteSaved(savedId: string): Promise<void>
    onData(cb: (id: string, data: string) => void): Unsub
    onState(cb: (s: Session) => void): Unsub // state, context, title, exit
    onRemoved(cb: (id: string) => void): Unsub
  }
  changes: {
    list(sessionId: string | null): Promise<ChangedFile[]> // vs HEAD, or the session's base commit
    diff(sessionId: string | null, path: string): Promise<FileDiff>
    onChanged(cb: () => void): Unsub // file watcher, debounced
  }
  files: {
    read(
      path: string,
    ): Promise<{ text: string; mtimeMs: number } | { binary: true } | { tooLarge: true }>
    write(
      path: string,
      text: string,
      expectedMtimeMs: number,
    ): Promise<{ ok: true; mtimeMs: number } | { ok: false; conflict: true; diskText: string }>
    show(path: string, rev: string): Promise<string> // file content at a revision, '' if absent
  }
  pr: {
    // Through the GitHub CLI (gh), which holds the sign-in. null = the branch has no pull request.
    status(sessionId: string | null): Promise<PrInfo | null>
    create(sessionId: string | null, text: string): Promise<PrInfo> // first line = title
  }
  git: {
    status(): Promise<GitStatus>
    branches(): Promise<{ current: string; branches: string[] }> // local branches, newest first
    switchBranch(name: string): Promise<void> // never forced; git refuses if work would be lost
    createBranch(name: string): Promise<void> // from the current commit, then switches to it
    setStaged(stage: string[], unstage: string[]): Promise<void>
    commit(message: string): Promise<void> // commits what is staged
    pull(): Promise<string>
    push(): Promise<string> // never forced
    openPr(url: string): Promise<void> // opens a github.com pull-request link in the browser
    generate(
      kind: 'commit' | 'pr',
      sessionId: string | null,
      confirmSecrets: boolean,
    ): Promise<{ text: string; via?: string } | NeedsConfirm> // via: the skill that polished it
    getFormat(kind: 'commit' | 'pr', scope: 'global' | 'project'): Promise<string>
    saveFormat(kind: 'commit' | 'pr', scope: 'global' | 'project', text: string): Promise<void>
    // project = the user's per-project format (kept in Leight's config folder, never in the repo),
    // repo = a file the repository itself ships (.leight/*.md, or its pull request template)
    formatSource(kind: 'commit' | 'pr'): Promise<'project' | 'repo' | 'global' | 'default'>
  }
  review: {
    // previous: findings already shown for this session, so a re-run does not repeat them.
    run(
      sessionId: string,
      confirmSecrets: boolean,
      previous: Finding[],
    ): Promise<ReviewResult | NeedsConfirm>
  }
  duel: {
    get(duelId: string): Promise<Duel>
    onChanged(cb: (d: Duel) => void): Unsub
    diff(duelId: string, side: 'a' | 'b', path: string): Promise<FileDiff>
    // Applies the winner to the original branch, then removes both worktrees.
    // On conflict nothing is removed and { ok: false, conflict } is returned.
    keep(duelId: string, side: 'a' | 'b'): Promise<{ ok: true } | { ok: false; conflict: string }>
    // Some files from one side and some from the other: path -> the side it is taken from. Applied
    // together or not at all, then both worktrees are removed.
    keepFiles(
      duelId: string,
      picks: Record<string, 'a' | 'b'>,
    ): Promise<{ ok: true } | { ok: false; conflict: string }>
    // Ends the duel (both agents stop, both worktrees go) and starts a normal Claude session in the
    // original folder (default model) with the whole original prompt and both results, saved as
    // patch files, so it can produce the final change.
    merge(duelId: string): Promise<Session>
    discard(duelId: string): Promise<void>
  }
  instructions: {
    // Text added to every session's system prompt: yours for all projects, and this project's own.
    // Kept in Leight's config folder, never in the repository.
    get(scope: 'global' | 'project'): Promise<string>
    set(scope: 'global' | 'project', text: string): Promise<void>
  }
  templates: {
    // Your own session templates (name + prompt), global or for this project. Kept in Leight's
    // config folder, never in the repository. Built-in ones live in the renderer.
    get(scope: 'global' | 'project'): Promise<Array<{ name: string; prompt: string }>>
    set(scope: 'global' | 'project', list: Array<{ name: string; prompt: string }>): Promise<void>
  }
  skills: {
    // Skills and commands Claude can run: the CLI's own list (user and plugins), plus the open
    // project's .claude skills and commands. Cached; force re-reads it (about a second, no model call).
    list(force: boolean): Promise<string[]>
    defaults(): Promise<{ global: string[]; project: string[] | null }>
    // Always added to every new session, before the picked ones. Kept in Leight's config folder.
    always(scope: 'global' | 'project'): Promise<string[]>
    setAlways(scope: 'global' | 'project', names: string[]): Promise<void>
    // project: null removes the project's own list so the global one applies again
    setDefaults(scope: 'global' | 'project', names: string[] | null): Promise<void>
  }
  settings: {
    get(): Promise<Settings>
    set(s: Settings): Promise<void>
  }
}

declare global {
  interface Window {
    leight: LeightApi
  }
}
