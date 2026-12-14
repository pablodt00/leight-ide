import { changeHooks, confirmDiscard, errorText, fail, get, set, setError, type Tab } from './store'

const L = () => window.leight

function patchTab(path: string, p: Partial<Tab>): void {
  set({ tabs: get().tabs.map((t) => (t.path === path ? { ...t, ...p } : t)) })
}
export const tabOf = (path: string | null): Tab | undefined =>
  get().tabs.find((t) => t.path === path)

// Opens a file in the editor. `rel`/`rev` say what "Show diff" compares with when the file is
// not at the project root (a worktree session's file is opened by absolute path).
const opening = new Set<string>() // a double click must not open two tabs
export async function openFile(
  path: string,
  o: { diff?: boolean; rel?: string; rev?: string } = {},
): Promise<void> {
  set({ view: 'editor' })
  const open = tabOf(path)
  if (open) {
    if (o.diff && !open.diff) patchTab(path, { diff: true })
    return set({ activeTab: path })
  }
  if (opening.has(path)) return
  opening.add(path)
  try {
    const r = await L().files.read(path)
    if ('binary' in r || 'tooLarge' in r) {
      setError(
        'editor',
        `${path} is ${'binary' in r ? 'a binary file (or not valid UTF-8)' : 'too large'}, so it cannot be opened here.`,
      )
      return
    }
    setError('editor', null)
    const tab: Tab = {
      path,
      text: r.text,
      base: r.text,
      mtimeMs: r.mtimeMs,
      dirty: false,
      rev: 0,
      diff: o.diff === true,
      diffPath: o.rel ?? path,
      diffRev: o.rev ?? 'HEAD',
      conflict: null,
    }
    if (!tabOf(path)) set({ tabs: [...get().tabs, tab] })
    set({ activeTab: path })
  } catch (e) {
    fail('editor', e)
  } finally {
    opening.delete(path)
  }
}

// "Edit" on a changed file: opens it with the diff on, in the session's worktree when it has one.
export function openChanged(sessionId: string | null, path: string): Promise<void> {
  const s = get().sessions.find((x) => x.id === sessionId)
  const wt = s?.worktree
  return openFile(wt ? `${wt}/${path}` : path, {
    diff: true,
    rel: path,
    rev: (wt && s?.baseCommit) || 'HEAD',
  })
}

export const setTabDiff = (path: string, diff: boolean): void => patchTab(path, { diff })

export async function closeTab(path: string): Promise<void> {
  settle(path)
  if (tabOf(path)?.dirty && !(await confirmDiscard([path]))) return
  live.delete(path)
  const tabs = get().tabs
  const i = tabs.findIndex((t) => t.path === path)
  const rest = tabs.filter((t) => t.path !== path)
  set({
    tabs: rest,
    activeTab:
      get().activeTab === path
        ? (rest[Math.min(i, rest.length - 1)]?.path ?? null)
        : get().activeTab,
  })
}

// The editor hands over its document on every change without turning it into a string (that is
// O(file size) per keystroke). The first change marks the tab dirty at once; the text is read, and
// dirtiness compared with the saved text, after a short pause or when something needs it.
const live = new Map<string, { toString(): string }>()
let settleTimer: ReturnType<typeof setTimeout> | undefined
export function edited(path: string, doc: { toString(): string }): void {
  const t = tabOf(path)
  if (!t) return
  live.set(path, doc)
  if (!t.dirty) patchTab(path, { dirty: true })
  clearTimeout(settleTimer)
  settleTimer = setTimeout(settleAll, 250)
}
export function settle(path: string): void {
  const doc = live.get(path)
  const t = tabOf(path)
  live.delete(path)
  if (!doc || !t) return
  const text = doc.toString()
  t.text = text // live buffer, no re-render
  const dirty = text !== t.base
  if (dirty !== t.dirty) patchTab(path, { dirty })
}
export function settleAll(): void {
  for (const p of [...live.keys()]) settle(p)
}

// Never overwrites: a stale mtime comes back as a conflict and the buffer stays untouched.
export async function save(path: string): Promise<'ok' | 'conflict' | 'error'> {
  settle(path)
  const t = tabOf(path)
  if (!t) return 'error'
  const text = t.text
  try {
    const r = await L().files.write(path, text, t.mtimeMs)
    if (r.ok) {
      settle(path)
      // typing may have continued during the write: judge by the tab as it is now
      patchTab(path, {
        base: text,
        mtimeMs: r.mtimeMs,
        dirty: (tabOf(path)?.text ?? text) !== text,
        conflict: null,
      })
      setError('editor', null)
      return 'ok'
    }
    const disk = await L().files.read(path)
    patchTab(path, {
      conflict: { diskText: r.diskText, mtimeMs: 'mtimeMs' in disk ? disk.mtimeMs : t.mtimeMs },
    })
    return 'conflict'
  } catch (e) {
    setError('editor', errorText(e))
    return 'error'
  }
}

export async function overwrite(path: string): Promise<void> {
  const t = tabOf(path)
  if (!t?.conflict) return
  patchTab(path, { mtimeMs: t.conflict.mtimeMs, conflict: null })
  if ((await save(path)) === 'ok') patchTab(path, { rev: (tabOf(path)?.rev ?? 0) + 1 })
}

export function loadDisk(path: string): void {
  const t = tabOf(path)
  if (!t?.conflict) return
  patchTab(path, {
    text: t.conflict.diskText,
    base: t.conflict.diskText,
    mtimeMs: t.conflict.mtimeMs,
    dirty: false,
    conflict: null,
    rev: t.rev + 1,
  })
}

export function dismissConflict(path: string): void {
  patchTab(path, { conflict: null })
}

// Called when the file watcher fires, and when a tab becomes active: a clean buffer follows the
// disk, a dirty one gets a conflict. Only the visible tab is read; the others are checked when
// they are shown.
export async function checkExternal(path: string): Promise<void> {
  settle(path)
  const t = tabOf(path)
  if (!t) return
  try {
    const r = await L().files.read(path)
    if (!('text' in r) || r.mtimeMs === t.mtimeMs) return
    settle(path)
    const cur = tabOf(path)
    if (!cur || r.mtimeMs === cur.mtimeMs) return
    if (!cur.dirty) {
      if (r.text !== cur.text)
        patchTab(path, {
          text: r.text,
          base: r.text,
          mtimeMs: r.mtimeMs,
          rev: cur.rev + 1,
          conflict: null,
        })
      else patchTab(path, { mtimeMs: r.mtimeMs })
    } else if (r.text !== cur.base) {
      patchTab(path, { conflict: { diskText: r.text, mtimeMs: r.mtimeMs } })
    } else {
      patchTab(path, { mtimeMs: r.mtimeMs })
    }
  } catch {
    /* deleted or unreadable: leave the tab as it is */
  }
}
changeHooks.push(() => {
  const s = get()
  if (s.view === 'editor' && s.activeTab) void checkExternal(s.activeTab)
})
