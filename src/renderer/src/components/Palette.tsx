import { useEffect, useMemo, useState } from 'preact/hooks'
import { Search } from '../icons'
import {
  commitFocus,
  generate,
  go,
  openNewSession,
  pull,
  pushConfirmed,
  resumeSaved,
  runReview,
  saveSession,
} from '../actions'
import { openFile } from '../editor'
import { groupSessions } from '../groups'
import { fuzzyFilter, fuzzyTop } from '../fuzzy'
import { notify, openFolder, select, set, shallow, useFileList, useStore } from '../store'
import { Modal } from './common'

interface Item {
  group: 'Actions' | 'Files' | 'Sessions'
  label: string
  mono?: boolean
  hint?: string
  run: () => void
}

export function Palette() {
  const s = useStore(
    (x) => ({
      files: x.files,
      sessions: x.sessions,
      saved: x.saved,
      selectedId: x.selectedId,
    }),
    shallow,
  )
  const [q, setQ] = useState('')
  const [idx, setIdx] = useState(0)
  const close = () => set({ palette: false })
  useFileList()
  const lowered = useMemo(() => s.files.map((f) => f.toLowerCase()), [s.files])

  const actions: Item[] = useMemo(() => {
    const a = (label: string, run: () => void, hint?: string): Item => ({
      group: 'Actions',
      label,
      run,
      hint,
    })
    const sel = s.sessions.find((x) => x.id === s.selectedId)
    return [
      a('New session', () => openNewSession()),
      a('Open folder', () => void openFolder()),
      a('Switch to Agent', () => go('agent'), 'Ctrl 1'),
      a('Switch to Editor', () => go('editor'), 'Ctrl 2'),
      a('Switch to Git', () => go('git'), 'Ctrl 3'),
      a('Git: commit', commitFocus),
      a('Git: generate commit message', () => {
        go('git')
        void generate('commit')
      }),
      a('Git: generate PR description', () => {
        go('git')
        void generate('pr')
      }),
      a('Git: pull', () => {
        go('git')
        void pull()
      }),
      a('Git: push', () => void pushConfirmed()),
      a('Save session', () => void saveSession(s.selectedId)),
      a('Second opinion', () => {
        if (!sel) return notify('Open a session first')
        if (sel.duelId) return notify('Second opinion is not available in an agent duel')
        if (sel.state === 'working') return notify('Wait until Claude stops working')
        select(sel.id)
        void runReview(sel.id)
      }),
      a('Settings', () => go('settings')),
    ]
  }, [s.selectedId, s.sessions])

  const mode = q.startsWith('@') ? 'files' : q.startsWith('#') ? 'sessions' : 'actions'
  const term = mode === 'actions' ? q : q.slice(1)
  const items: Item[] = useMemo(() => {
    if (mode === 'files')
      return fuzzyTop(s.files, lowered, term, 50).map((f): Item => ({
        group: 'Files',
        label: f,
        mono: true,
        run: () => void openFile(f),
      }))
    if (mode === 'sessions') {
      const all: Item[] = [
        ...groupSessions(s.sessions).map((x): Item => ({
          group: 'Sessions',
          label: x.title,
          hint: x.duelId ? 'agent duel' : 'active',
          run: () => select(x.select),
        })),
        ...s.saved.map((x): Item => ({
          group: 'Sessions',
          label: x.title,
          hint: 'saved, resume',
          run: () => void resumeSaved(x.id),
        })),
      ]
      return fuzzyFilter(all, term, (i) => i.label)
    }
    const found = fuzzyFilter(actions, term, (i) => i.label)
    if (term.trim())
      found.push({
        group: 'Sessions',
        label: `New session named “${term.trim()}”`,
        run: () => openNewSession(term.trim()),
      })
    return found
  }, [mode, term, actions, s.files, lowered, s.sessions, s.saved])

  const cur = Math.min(idx, Math.max(0, items.length - 1))
  const run = (i: Item | undefined) => {
    if (!i) return
    close()
    i.run()
  }
  const onKey = (e: KeyboardEvent) => {
    const n = Math.max(1, items.length)
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setIdx((cur + 1) % n)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setIdx((cur - 1 + n) % n)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      run(items[cur])
    }
  }
  useEffect(() => {
    document.getElementById(`pal-${cur}`)?.scrollIntoView({ block: 'nearest' })
  }, [cur])

  let last = ''
  return (
    <Modal label="Command palette" onClose={close} class="palette">
      <div class="pal-input">
        <Search />
        <input
          data-autofocus
          role="combobox"
          aria-expanded="true"
          aria-controls="pal-list"
          aria-activedescendant={items.length ? `pal-${cur}` : undefined}
          aria-label="Search actions, @ files, # sessions"
          placeholder="Search actions, @ files, # sessions"
          value={q}
          onInput={(e) => {
            setQ(e.currentTarget.value)
            setIdx(0)
          }}
          onKeyDown={onKey}
        />
      </div>
      <div class="pal-list" id="pal-list" role="listbox">
        {items.length === 0 && <p class="empty pad">No matches.</p>}
        {items.map((it, i) => {
          const head = it.group !== last ? it.group : null
          last = it.group
          return (
            <div key={`${it.group}:${it.label}:${i}`}>
              {head && <h2>{head}</h2>}
              <div
                id={`pal-${i}`}
                role="option"
                aria-selected={i === cur}
                class={i === cur ? 'row on pal-row' : 'row pal-row'}
                onMouseMove={() => setIdx(i)}
                onClick={() => run(it)}
              >
                <span class={it.mono ? 'mono' : ''}>{it.label}</span>
                {it.hint && <kbd>{it.hint}</kbd>}
              </div>
            </div>
          )
        })}
      </div>
      <div class="pal-foot muted">
        <span>
          <kbd>@</kbd> files
        </span>
        <span>
          <kbd>#</kbd> sessions
        </span>
        <span class="grow" />
        <span>
          <kbd>Enter</kbd> run
        </span>
        <span>
          <kbd>Esc</kbd> close
        </span>
      </div>
    </Modal>
  )
}
