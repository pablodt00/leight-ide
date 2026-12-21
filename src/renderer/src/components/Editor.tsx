import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { Chevron, Close, FileIcon, Folder } from '../icons'
import {
  checkExternal,
  closeTab,
  edited,
  loadDisk,
  openChanged,
  openFile,
  overwrite,
  save,
  setTabDiff,
  settleAll,
  tabOf,
} from '../editor'
import { changesFor, sameFiles, set, shallow, useFileList, useStore } from '../store'
import { Banner, Empty, Modal, Spinner } from './common'
import { statusColor } from './Changes'
import { PanelToggle, Splitter } from './Splitter'
import type { Handle } from './cm'
import type { ChangedFile } from '../../../shared/api'

interface Node {
  name: string
  path: string
  dirs: Map<string, Node>
  files: string[]
}

function buildTree(paths: string[]): Node {
  const root: Node = { name: '', path: '', dirs: new Map(), files: [] }
  for (const p of paths) {
    const parts = p.split('/')
    let n = root
    for (let i = 0; i < parts.length - 1; i++) {
      const name = parts[i]!
      let c = n.dirs.get(name)
      if (!c)
        n.dirs.set(
          name,
          (c = { name, path: parts.slice(0, i + 1).join('/'), dirs: new Map(), files: [] }),
        )
      n = c
    }
    n.files.push(p)
  }
  return root
}

function TreeNode(props: {
  n: Node
  depth: number
  open: Set<string>
  toggle: (p: string) => void
  active: string | null
  status: Map<string, string> // changed files: path -> status letter
  marked: Set<string> // folders that contain a changed file
}) {
  const { n, depth } = props
  const dirs = [...n.dirs.values()].sort((a, b) => a.name.localeCompare(b.name))
  const files = [...n.files].sort((a, b) => a.localeCompare(b))
  const pad = (d: number) => `pad${Math.min(d, 8)}`
  return (
    <>
      {dirs.map((d) => {
        const open = props.open.has(d.path)
        return (
          <li key={d.path}>
            <button
              type="button"
              class={`row tree ${pad(depth)}`}
              aria-expanded={open}
              onClick={() => props.toggle(d.path)}
            >
              <Chevron open={open} />
              <Folder />
              <span class="trunc">{d.name}</span>
              {props.marked.has(d.path) && (
                <span class="dot warn tiny-dot" role="img" aria-label="contains changes" />
              )}
            </button>
            {open && (
              <ul class="tree-list">
                <TreeNode
                  n={d}
                  depth={depth + 1}
                  open={props.open}
                  toggle={props.toggle}
                  active={props.active}
                  status={props.status}
                  marked={props.marked}
                />
              </ul>
            )}
          </li>
        )
      })}
      {files.map((f) => {
        const st = props.status.get(f)
        return (
          <li key={f}>
            <button
              type="button"
              class={`row tree ${pad(depth)}${f === props.active ? ' on' : ''}`}
              disabled={st === 'D'}
              onClick={() => void openFile(f)}
              title={st === 'D' ? `${f} (deleted)` : f}
            >
              <span class="chev-gap" />
              <FileIcon />
              <span class="trunc grow">{f.slice(f.lastIndexOf('/') + 1)}</span>
              {st && (
                <span class={`${statusColor(st)} tstat`} aria-label={`status ${st}`}>
                  {st}
                </span>
              )}
            </button>
          </li>
        )
      })}
    </>
  )
}

function ConflictDialog(props: { path: string; onClose: () => void }) {
  const t = tabOf(props.path)
  if (!t?.conflict) return null
  const c = t.conflict
  const close = props.onClose
  return (
    <Modal label="File changed on disk" onClose={close} class="wide">
      <h2 class="modal-title">{props.path} changed on disk</h2>
      <p class="modal-body">
        Your unsaved edit and the version on disk differ. Nothing is overwritten until you choose.
      </p>
      <div class="two">
        <div>
          <b>Your edit</b>
          <pre class="raw">{t.text}</pre>
        </div>
        <div>
          <b>On disk</b>
          <pre class="raw">{c.diskText}</pre>
        </div>
      </div>
      <div class="modal-actions">
        <button type="button" class="btn" data-autofocus onClick={close}>
          Cancel
        </button>
        <button
          type="button"
          class="btn"
          onClick={() => {
            loadDisk(props.path)
            close()
          }}
        >
          Load disk version
        </button>
        <button
          type="button"
          class="btn danger"
          onClick={() => {
            void overwrite(props.path)
            close()
          }}
        >
          Keep mine and overwrite
        </button>
      </div>
    </Modal>
  )
}

export function EditorView() {
  const s = useStore(
    (x) => ({
      files: x.files,
      tick: x.tick,
      selectedId: x.selectedId,
      inWorktree: !!x.sessions.find((y) => y.id === x.selectedId)?.worktree,
      hasProject: !!x.project,
      tabs: x.tabs,
      activeTab: x.activeTab,
      treeCollapsed: x.collapsed.tree,
    }),
    shallow,
  )
  const host = useRef<HTMLDivElement>(null)
  const cm = useRef<Handle | null>(null)
  const [ready, setReady] = useState(false)
  const [changed, setChanged] = useState<ChangedFile[]>([])
  const [conflictOpen, setConflictOpen] = useState(false)
  const [open, setOpen] = useState<Set<string>>(new Set())
  const tab = tabOf(s.activeTab)
  const showDiff = tab?.diff ?? false
  const tree = useMemo(() => buildTree(s.files), [s.files])
  useFileList()

  // Changed files of the selected session. The tree's own markers only apply to the project
  // checkout: a worktree session changes files somewhere else.
  const sid = s.selectedId
  const { inWorktree, hasProject } = s
  useEffect(() => {
    if (!hasProject) return setChanged([])
    let live = true
    changesFor(sid).then(
      (f) => live && setChanged((old) => (sameFiles(old, f) ? old : f)),
      () => live && setChanged([]),
    )
    return () => {
      live = false
    }
  }, [sid, s.tick, hasProject])
  const { status, marked } = useMemo(() => {
    const status = new Map<string, string>()
    const marked = new Set<string>()
    if (!inWorktree)
      for (const f of changed) {
        status.set(f.path, f.status)
        const parts = f.path.split('/')
        for (let i = 1; i < parts.length; i++) marked.add(parts.slice(0, i).join('/'))
      }
    return { status, marked }
  }, [changed, inWorktree])

  // CodeMirror is created on first mount and destroyed when the view is left.
  const activePath = useRef<string | null>(null)
  activePath.current = s.activeTab
  useEffect(() => {
    let dead = false
    let handle: Handle | null = null
    void import('./cm').then((m) => {
      if (dead || !host.current) return
      handle = m.createEditor(host.current, {
        onChange: (doc) => activePath.current && edited(activePath.current, doc),
        onSave: () => {
          const p = activePath.current
          if (p) void save(p).then((r) => r === 'conflict' && setConflictOpen(true))
        },
      })
      cm.current = handle
      setReady(true)
    })
    return () => {
      dead = true
      handle?.destroy()
      cm.current = null
    }
  }, [])

  // Show the active tab's buffer (again when it was replaced from outside).
  const rev = tab?.rev
  const path = tab?.path
  useEffect(() => {
    if (!ready || !cm.current) return
    settleAll() // the tab we just left may still have unread edits
    const t = tabOf(path ?? null)
    cm.current.setDoc(t?.path ?? '', t?.text ?? '')
    if (path) void checkExternal(path) // other tabs are only checked when they are shown
  }, [ready, path, rev])

  // forget the editor state of closed tabs
  const paths = s.tabs.map((t) => t.path).join('\0')
  useEffect(() => {
    cm.current?.keep(new Set(s.tabs.map((t) => t.path)))
  }, [ready, paths])

  useEffect(() => {
    const h = cm.current
    if (!ready || !h || !path) return
    if (!showDiff) return h.setDiff(null)
    let live = true
    const t = tabOf(path)
    window.leight.files.show(t?.diffPath ?? path, t?.diffRev ?? 'HEAD').then(
      (orig) => live && h.setDiff(orig),
      () => live && h.setDiff(''),
    )
    return () => {
      live = false
    }
  }, [ready, showDiff, path, rev])

  const toggle = (p: string) =>
    setOpen((o) => {
      const n = new Set(o)
      if (!n.delete(p)) n.add(p)
      return n
    })
  const doSave = async () => {
    if (path && (await save(path)) === 'conflict') setConflictOpen(true)
  }
  return (
    <>
      {!s.treeCollapsed && (
        <>
          <aside class="pane tree-pane">
            <div class="head">
              <b>Files</b>
              <span class="grow" />
              <PanelToggle id="tree" name="file tree" side="left" />
            </div>
            <div class="scroll">
              {!hasProject ? (
                <p class="empty pad">No project open.</p>
              ) : (
                <>
                  {changed.length > 0 && (
                    <>
                      <h3 class="tree-sec">Changes ({changed.length})</h3>
                      <ul class="tree-list chg-list">
                        {changed.map((f) => (
                          <li key={f.path}>
                            <button
                              type="button"
                              class="row tree mono pad0"
                              disabled={f.status === 'D'}
                              title={f.status === 'D' ? `${f.path} (deleted)` : f.path}
                              onClick={() => void openChanged(sid, f.path)}
                            >
                              <span class={`${statusColor(f.status)} tstat`}>{f.status}</span>
                              <span class="trunc">{f.path}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                      <h3 class="tree-sec">All files</h3>
                    </>
                  )}
                  <ul class="tree-list root">
                    <TreeNode
                      n={tree}
                      depth={0}
                      open={open}
                      toggle={toggle}
                      active={s.activeTab}
                      status={status}
                      marked={marked}
                    />
                  </ul>
                </>
              )}
            </div>
          </aside>
          <Splitter id="tree" dir={1} label="Resize the file tree" />
        </>
      )}
      <section class="pane grow editor-pane">
        <div class="head tabs">
          {s.treeCollapsed && <PanelToggle id="tree" name="file tree" side="left" />}
          <div
            class="tablist"
            role="tablist"
            aria-label="Open files"
            onKeyDown={(e) => {
              // Arrow keys move between tabs (roving tabindex); only the active tab is in the Tab order.
              const i = s.tabs.findIndex((x) => x.path === s.activeTab)
              const to =
                e.key === 'ArrowRight'
                  ? i + 1
                  : e.key === 'ArrowLeft'
                    ? i - 1
                    : e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                        ? s.tabs.length - 1
                        : null
              if (to === null || !(e.target as HTMLElement).matches('[role=tab]')) return
              e.preventDefault()
              const next = s.tabs[(to + s.tabs.length) % s.tabs.length]
              if (!next) return
              set({ activeTab: next.path })
              requestAnimationFrame(() =>
                document.querySelector<HTMLElement>('.etab.on [role=tab]')?.focus(),
              )
            }}
          >
            {s.tabs.map((t) => (
              <span class={t.path === s.activeTab ? 'etab on' : 'etab'} key={t.path}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={t.path === s.activeTab}
                  tabIndex={t.path === s.activeTab ? 0 : -1}
                  onClick={() => set({ activeTab: t.path })}
                  title={t.path}
                >
                  {t.path.slice(t.path.lastIndexOf('/') + 1)}
                  {t.dirty && <span class="dot warn" role="img" aria-label="unsaved" />}
                </button>
                <button
                  type="button"
                  class="icon-btn"
                  aria-label={`Close ${t.path}`}
                  onClick={() => void closeTab(t.path)}
                >
                  <Close />
                </button>
              </span>
            ))}
          </div>
          <span class="grow" />
          {tab?.dirty && <span class="muted">Unsaved changes</span>}
          {tab && (
            <>
              <button
                type="button"
                class="btn sm"
                aria-pressed={showDiff}
                onClick={() => setTabDiff(tab.path, !showDiff)}
              >
                {showDiff ? 'Hide diff' : 'Show diff'}
              </button>
              <button
                type="button"
                class="btn sm pri"
                disabled={!tab.dirty}
                onClick={() => void doSave()}
              >
                Save <kbd>Ctrl S</kbd>
              </button>
            </>
          )}
        </div>
        <Banner area="editor" />
        {tab?.conflict && (
          <div class="banner warn" role="alert">
            <span class="banner-text">This file changed on disk while you have unsaved edits.</span>
            <button type="button" class="btn sm" onClick={() => setConflictOpen(true)}>
              Compare
            </button>
          </div>
        )}
        {!ready && (
          <div class="pad">
            <Spinner />
          </div>
        )}
        {ready && !tab && (
          <Empty
            title="No file open"
            hint="Pick a file in the tree, or press Ctrl Shift P and type @."
          />
        )}
        <div class={tab ? 'cm-host' : 'cm-host hidden'} ref={host} />
      </section>
      {conflictOpen && tab?.conflict && (
        <ConflictDialog path={tab.path} onClose={() => setConflictOpen(false)} />
      )}
    </>
  )
}
