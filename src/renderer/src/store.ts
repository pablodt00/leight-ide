import { useEffect, useRef, useState } from 'preact/hooks'
import { applySaved, load as loadPanels, type PanelId } from './panels'
import type { FindingItem } from './review'
import type { PrInfo } from '../../shared/pr'
import { h, type ComponentChildren } from 'preact'
import type {
  ChangedFile,
  Duel,
  GitStatus,
  Limits,
  Project,
  SavedSession,
  SecretHit,
  Session,
  Settings,
} from '../../shared/api'

export type View = 'agent' | 'editor' | 'git' | 'settings'
export type ErrorArea = 'app' | 'agent' | 'changes' | 'git' | 'editor'
export type FormatSource = 'project' | 'repo' | 'global' | 'default'

export interface ConfirmReq {
  title: string
  body: ComponentChildren
  confirm: string
  danger?: boolean
  resolve: (ok: boolean) => void
}

// Kept per session even when the panel is closed, so a re-run knows what was already shown.
export interface ReviewState {
  status: 'loading' | 'done' | 'error'
  items: FindingItem[]
  raw?: string // the answer as written, when it could not be read as findings
  error?: string
  shown: boolean
}

// An open editor tab. `text` is the live buffer and is mutated in place (no re-render per keystroke).
export interface Tab {
  path: string
  text: string
  base: string // text as last saved or loaded
  mtimeMs: number
  dirty: boolean
  rev: number // bumped when the buffer is replaced from outside the editor
  diff: boolean // "Show diff" is on for this tab
  diffPath: string // path for files.show: relative to the project root
  diffRev: string // what to diff against: HEAD, or a worktree session's base commit
  conflict: { diskText: string; mtimeMs: number } | null
}

export interface State {
  claude: { installed: boolean; version?: string } | null
  project: Project | null
  notRepo: string | null
  notRepoRepos: string[] // repositories found inside the folder that is not one itself
  loading: boolean
  sessions: Session[]
  selectedId: string | null
  saved: SavedSession[]
  view: View
  newSession: boolean
  newPrompt: string
  skillsChosen: string[] | null // null until pre-selected from the defaults
  skillDefaults: { global: string[]; project: string[] | null } | null
  instructions: { global: string; project: string } | null // standing instructions, loaded lazily
  gitStatus: GitStatus | null
  files: string[]
  settings: Settings
  duels: Record<string, Duel>
  reviews: Record<string, ReviewState>
  limits: Limits | null // account usage limits, from the status line
  tick: number // bumped whenever the file watcher fires
  errors: Partial<Record<ErrorArea, string>>
  notice: string | null
  confirm: ConfirmReq | null
  palette: boolean
  tabs: Tab[]
  activeTab: string | null
  commitMessage: string
  prText: string
  gitBusy: '' | 'commit' | 'pull' | 'push' | 'genCommit' | 'genPr' | 'prCreate' | 'prStatus'
  gitInfo: string | null
  prLink: string | null // from the last push
  pr: PrInfo | null // the branch's pull request, once read through gh
  formatSource: FormatSource
  collapsed: Record<PanelId, boolean>
}

let state: State = {
  claude: null,
  project: null,
  notRepo: null,
  notRepoRepos: [],
  loading: true,
  sessions: [],
  selectedId: null,
  saved: [],
  view: 'agent',
  newSession: false,
  newPrompt: '',
  skillsChosen: null,
  skillDefaults: null,
  instructions: null,
  gitStatus: null,
  files: [],
  settings: { duelModel: '', reviewModel: '', polish: 'auto', theme: 'system', notify: true },
  duels: {},
  reviews: {},
  limits: null,
  tick: 0,
  errors: {},
  notice: null,
  confirm: null,
  palette: false,
  tabs: [],
  activeTab: null,
  commitMessage: '',
  prText: '',
  gitBusy: '',
  gitInfo: null,
  prLink: null,
  pr: null,
  formatSource: 'default',
  collapsed: { rail: false, aside: false, tree: false, commit: false, ...loadPanels().collapsed },
}

const subs = new Set<() => void>()
export const get = (): State => state
export function set(patch: Partial<State>): void {
  const next = { ...state, ...patch }
  // an agent error belongs to the session it happened in
  if (patch.selectedId !== undefined && patch.selectedId !== state.selectedId && !patch.errors) {
    next.errors = { ...next.errors }
    delete next.errors.agent
  }
  state = next
  subs.forEach((f) => f())
}

// One level deep equality for selectors that return an object or an array.
export function shallow<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  const ka = Object.keys(a)
  return (
    ka.length === Object.keys(b).length &&
    ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
  )
}

// Re-renders only when the selected value changes (Object.is, or `eq`). No argument = the whole state.
export function useStore(): State
export function useStore<T>(sel: (s: State) => T, eq?: (a: T, b: T) => boolean): T
export function useStore<T>(
  sel?: (s: State) => T,
  eq: (a: T, b: T) => boolean = Object.is,
): State | T {
  const [, bump] = useState(0)
  const r = useRef({ sel, eq, val: undefined as State | T | undefined })
  const c = r.current
  c.sel = sel
  c.eq = eq
  c.val = sel ? sel(state) : state
  useEffect(() => {
    const f = () => {
      const n = c.sel ? c.sel(state) : state
      if (!c.eq(n as T, c.val as T)) bump((x) => x + 1)
    }
    subs.add(f)
    f() // a change between the render and this effect
    return () => {
      subs.delete(f)
    }
  }, [])
  return c.val as State | T
}

// Tabs with unsaved edits. The window asks before it closes (see App.tsx).
export const dirtyTabs = (s: State = state): Tab[] => s.tabs.filter((t) => t.dirty)

// True when nothing would be lost, or the user agreed to discard the unsaved tabs.
export async function confirmDiscard(paths = dirtyTabs().map((t) => t.path)): Promise<boolean> {
  if (!paths.length) return true
  return askConfirm({
    title: 'Discard unsaved changes?',
    body:
      paths.length === 1
        ? `Discard unsaved changes in ${paths[0]}?`
        : h('div', null, [
            h('p', null, 'Discard unsaved changes in these files?'),
            h(
              'ul',
              { class: 'plain mono' },
              paths.map((p) => h('li', { key: p }, p)),
            ),
          ]),
    confirm: 'Discard',
    danger: true,
  })
}

export function errorText(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e)
  return m.replace(/^Error invoking remote method '[^']*': (Error: )?/, '')
}
export function setError(area: ErrorArea, msg: string | null): void {
  const errors = { ...state.errors }
  if (msg) errors[area] = msg
  else delete errors[area]
  set({ errors })
}
export function fail(area: ErrorArea, e: unknown): void {
  // The list on screen is out of date (the session was removed): refresh it, do not show an error.
  if (/Unknown session/.test(errorText(e))) return void reconcileSessions()
  setError(area, errorText(e))
}

export async function reconcileSessions(): Promise<void> {
  try {
    const sessions = await window.leight.sessions.list()
    const ok = sessions.some((x) => x.id === state.selectedId)
    set({ sessions, selectedId: ok ? state.selectedId : firstOf(sessions, state.project?.root) })
  } catch {
    /* the list stays as it was; the next state event refreshes it */
  }
}

let noticeTimer: ReturnType<typeof setTimeout> | undefined
export function notify(text: string): void {
  set({ notice: text })
  clearTimeout(noticeTimer)
  noticeTimer = setTimeout(() => set({ notice: null }), 3500)
}

export function askConfirm(req: Omit<ConfirmReq, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => {
    state.confirm?.resolve(false)
    set({
      confirm: {
        ...req,
        resolve: (ok) => {
          set({ confirm: null })
          resolve(ok)
        },
      },
    })
  })
}

export function secretsText(hits: SecretHit[]): string[] {
  return hits.map((h) => `Line ${h.line}: ${h.kind}`)
}

// Sessions of other folders keep running and stay in the rail, but are never picked for the open one.
export const firstOf = (sessions: Session[], root: string | undefined): string | null =>
  sessions.find((s) => s.root === root)?.id ?? null

export const selectedSession = (s: State): Session | null =>
  s.sessions.find((x) => x.id === s.selectedId) ?? null

export const changeHooks: Array<() => void> = []

function upsert(list: Session[], s: Session): Session[] {
  return list.some((x) => x.id === s.id) ? list.map((x) => (x.id === s.id ? s : x)) : [...list, s]
}

export function select(id: string): void {
  set({ selectedId: id, newSession: false, view: 'agent' })
}

// Errors raised by a refresh go away when the next refresh works (and only those).
const refreshErr: Partial<Record<ErrorArea, boolean>> = {}
function refreshed(area: ErrorArea, e?: unknown): void {
  if (e === undefined) {
    if (refreshErr[area]) setError(area, null)
    refreshErr[area] = false
  } else {
    fail(area, e)
    refreshErr[area] = !!state.errors[area]
  }
}

export async function refreshGit(): Promise<void> {
  if (!state.project) return
  try {
    set({ gitStatus: await window.leight.git.status() })
    refreshed('git')
  } catch (e) {
    refreshed('git', e)
  }
}

export async function loadFiles(): Promise<void> {
  if (!state.project) return
  filesStale = false
  try {
    const files = await window.leight.project.listFiles()
    const old = state.files
    if (files.length !== old.length || files.some((f, i) => f !== old[i])) set({ files })
    refreshed('app')
  } catch (e) {
    refreshed('app', e)
  }
}

// The file list (tree, palette) is read once per project. While a view that shows it is open it
// follows the file watcher, debounced; otherwise it is only marked stale and read when needed.
let filesWanted = 0
let filesStale = false
let filesTimer: ReturnType<typeof setTimeout> | undefined
export function useFileList(): void {
  useEffect(() => {
    filesWanted++
    if (filesStale) void loadFiles()
    return () => {
      filesWanted--
    }
  }, [])
}
changeHooks.push(() => {
  if (!filesWanted) {
    filesStale = true
    return
  }
  clearTimeout(filesTimer)
  filesTimer = setTimeout(() => void loadFiles(), 600)
})

// One changes.list per session and watcher tick, shared by every component that shows it.
let chTick = -1
let chCache = new Map<string | null, Promise<ChangedFile[]>>()
export function changesFor(sessionId: string | null): Promise<ChangedFile[]> {
  if (chTick !== state.tick) {
    chTick = state.tick
    chCache = new Map()
  }
  let p = chCache.get(sessionId)
  if (!p) {
    p = window.leight.changes.list(sessionId)
    chCache.set(sessionId, p)
    p.catch(() => chCache.delete(sessionId))
  }
  return p
}
export const sameFiles = (a: ChangedFile[], b: ChangedFile[]): boolean =>
  a.length === b.length &&
  a.every((f, i) => {
    const g = b[i]!
    return (
      f.path === g.path &&
      f.status === g.status &&
      f.added === g.added &&
      f.removed === g.removed &&
      f.staged === g.staged &&
      f.oldPath === g.oldPath
    )
  })

export async function loadSaved(): Promise<void> {
  try {
    set({ saved: await window.leight.sessions.saved() })
  } catch (e) {
    fail('app', e)
  }
}

// Only this replaces the open project. Callers that open another one ask about unsaved tabs first
// (confirmDiscard), before the folder is chosen: main switches as soon as it answers.
export async function enterProject(p: Project): Promise<void> {
  const L = window.leight
  set({
    project: p,
    notRepo: null,
    notRepoRepos: [],
    tabs: [],
    activeTab: null,
    reviews: {},
    duels: {},
    errors: {},
    skillsChosen: null,
    skillDefaults: null,
    instructions: null,
    gitStatus: null,
    commitMessage: '',
    prText: '',
    files: [],
    saved: [],
    gitInfo: null,
    prLink: null,
    pr: null,
    newSession: false,
    newPrompt: '',
  })
  try {
    const [sessions, settings] = await Promise.all([L.sessions.list(), L.settings.get()])
    const selectedId = firstOf(sessions, p.root)
    set({ sessions, settings, selectedId, newSession: selectedId === null })
  } catch (e) {
    fail('app', e)
  }
  void loadSaved()
  void refreshGit()
  void loadFiles()
}

async function handleOpen(
  r: Project | { notRepo: true; path: string; repos?: string[] } | null,
): Promise<void> {
  if (!r) return
  // A folder that is not a repository does not replace the open project: main keeps it too.
  if ('notRepo' in r) set({ notRepo: r.path, notRepoRepos: r.repos ?? [], view: 'agent' })
  else await enterProject(r)
}

export const cancelNotRepo = (): void => set({ notRepo: null, notRepoRepos: [] })

export async function openFolder(): Promise<void> {
  if (!(await confirmDiscard())) return
  try {
    await handleOpen(await window.leight.project.open())
  } catch (e) {
    fail('app', e)
  }
}

export async function openWorkspace(path: string): Promise<void> {
  if (!(await confirmDiscard())) return
  try {
    await enterProject(await window.leight.project.openWorkspace(path))
  } catch (e) {
    fail('app', e)
  }
}
// Which repository of a workspace the Git view and the branch menu act on.
export async function switchRepo(path: string): Promise<void> {
  try {
    set({ project: await window.leight.project.setRepo(path) })
    await Promise.all([refreshGit(), loadFiles()])
  } catch (e) {
    fail('app', e)
  }
}
export async function openRepo(path: string): Promise<void> {
  if (!(await confirmDiscard())) return
  try {
    const r = await window.leight.project.openPath(path)
    if ('notRepo' in r) throw new Error('That folder is no longer a Git repository')
    await handleOpen(r)
  } catch (e) {
    fail('app', e)
  }
}
export async function runGitInit(): Promise<void> {
  const path = state.notRepo
  if (path === null || !(await confirmDiscard())) return
  try {
    await enterProject(await window.leight.project.gitInit(path))
  } catch (e) {
    fail('app', e)
  }
}

export async function init(): Promise<void> {
  const L = window.leight
  applySaved()
  L.sessions.onState((s) => {
    set({ sessions: upsert(state.sessions, s) })
  })
  L.sessions.onRemoved((id) => {
    const sessions = state.sessions.filter((s) => s.id !== id)
    const gone = state.selectedId === id
    const selectedId = gone ? firstOf(sessions, state.project?.root) : state.selectedId
    set({ sessions, selectedId, newSession: gone && selectedId === null ? true : state.newSession })
  })
  L.duel.onChanged((d) => set({ duels: { ...state.duels, [d.id]: d } }))
  L.limits.onChanged((limits) => set({ limits }))
  void L.limits
    .get()
    .then((limits) => limits && set({ limits }))
    .catch(() => {})
  L.changes.onChanged(() => {
    set({ tick: state.tick + 1 })
    void refreshGit()
    changeHooks.forEach((f) => f())
  })
  try {
    const claude = await L.app.detectClaude()
    set({ claude })
    const project = await L.project.current()
    if (project) await enterProject(project)
  } catch (e) {
    fail('app', e)
  }
  set({ loading: false })
}

export type { ChangedFile }
