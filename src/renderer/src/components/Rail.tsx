import { useEffect, useRef, useState } from 'preact/hooks'
import { Close, Gear, Pencil, Play, Plus, Trash } from '../icons'
import {
  closeSession,
  copyText,
  deleteSaved,
  openNewSession,
  renameSession,
  resumeSaved,
} from '../actions'
import { get, select, set, shallow, useStore } from '../store'
import type { Session } from '../../../shared/api'
import { groupSessions, type Group } from '../groups'
import { Dot, stateLabel } from './common'
import { PanelToggle } from './Splitter'

function ActiveRow(props: { s: Session; on: boolean }) {
  const { s } = props
  const [editing, setEditing] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (editing) input.current?.select()
  }, [editing])
  const done = (save: boolean) => {
    setEditing(false)
    if (save && input.current) void renameSession(s.id, input.current.value)
  }
  return (
    <div class={props.on ? 's on' : 's'}>
      {editing ? (
        <input
          ref={input}
          class="rename"
          aria-label="Session title"
          defaultValue={s.title}
          onBlur={() => done(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') done(true)
            if (e.key === 'Escape') done(false)
          }}
        />
      ) : (
        <button
          type="button"
          class="s-main"
          title={`${s.title}, ${who(s)}, ${stateLabel(s.state)}${costOf(s) && `, ${costOf(s)}`}`}
          aria-current={props.on}
          onClick={() => select(s.id)}
          onDblClick={() => setEditing(true)}
        >
          <Dot state={s.state} />
          <b class="trunc">{s.title}</b>
          <small class="trunc">
            {who(s)}, {stateLabel(s.state)}
            {costOf(s) && `, ${costOf(s)}`}
          </small>
        </button>
      )}
      <span class="s-actions">
        <button
          type="button"
          class="icon-btn"
          aria-label={`Rename ${s.title}`}
          onClick={() => setEditing(true)}
        >
          <Pencil />
        </button>
        <button
          type="button"
          class="icon-btn"
          aria-label={`Close ${s.title}`}
          onClick={() => void closeSession(s)}
        >
          <Close />
        </button>
      </span>
    </div>
  )
}

// A duel is one row: both sessions, the most urgent state, and one close button (discards the duel).
function DuelRow(props: { g: Group; on: boolean }) {
  const { g } = props
  const st = (x: Session | null) => (x ? stateLabel(x.state) : '-')
  const line = `Agent duel: A ${st(g.a)}, B ${st(g.b)}`
  const first = get().sessions.find((x) => x.id === g.select)
  return (
    <div class={props.on ? 's on' : 's'}>
      <button
        type="button"
        class="s-main"
        title={`${g.title}. ${line}`}
        aria-current={props.on}
        onClick={() => select(g.select)}
      >
        <Dot state={g.state} />
        <b class="trunc">{g.title}</b>
        <small class="trunc">{line}</small>
      </button>
      <span class="s-actions">
        <button
          type="button"
          class="icon-btn"
          aria-label={`Close ${g.title}`}
          onClick={() => first && void closeSession(first)}
        >
          <Close />
        </button>
      </span>
    </div>
  )
}

// Both sides of a duel get the same title from Claude, so say which one this is.
const who = (s: { side: 'a' | 'b' | null }) =>
  s.side ? `Claude, duel ${s.side.toUpperCase()}` : 'Claude'

// Claude's own estimate, so it is shown with a "~". Hidden until the status line reports one.
const costOf = (s: { cost?: number | null }) =>
  typeof s.cost === 'number' ? `~$${s.cost < 10 ? s.cost.toFixed(2) : s.cost.toFixed(0)}` : ''

export function Rail() {
  const s = useStore(
    (x) => ({
      sessions: x.sessions,
      saved: x.saved,
      project: x.project,
      newSession: x.newSession,
      view: x.view,
      selectedId: x.selectedId,
      railCollapsed: x.collapsed.rail,
    }),
    shallow,
  )
  const day = (t: number) =>
    new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
  return (
    <nav class={s.railCollapsed ? 'rail min' : 'rail'} aria-label="Sessions">
      <button
        type="button"
        class="btn new"
        disabled={!s.project}
        onClick={() => openNewSession()}
        title="New session"
      >
        <Plus />
        <span class="lbl">New session</span>
      </button>
      <h2>Active</h2>
      {s.sessions.length === 0 && <p class="empty lbl">No sessions yet.</p>}
      {groupSessions(s.sessions).map((g) => {
        const on = !s.newSession && s.view === 'agent' && g.ids.includes(s.selectedId ?? '')
        const x = s.sessions.find((y) => y.id === g.select)
        return g.duelId ? (
          <DuelRow key={g.key} g={g} on={on} />
        ) : (
          x && <ActiveRow key={x.id} s={x} on={on} />
        )
      })}
      <h2>Saved</h2>
      {s.saved.length === 0 && <p class="empty lbl">Nothing saved.</p>}
      {s.saved.map((x) => (
        <div class="card saved" key={x.id}>
          <div class="saved-head">
            <div class="grow lbl">
              <b class="trunc">{x.title}</b>
              <div class="muted small trunc">
                Claude, {x.branch}, {day(x.savedAt)}
              </div>
            </div>
            <button
              type="button"
              class="icon-btn"
              aria-label={`Delete saved session ${x.title}`}
              onClick={() => void deleteSaved(x.id, x.title)}
            >
              <Trash />
            </button>
          </div>
          <code class="muted mono tiny trunc lbl" title={x.resumeCommand}>
            {x.resumeCommand}
          </code>
          <div class="row-gap">
            <button
              type="button"
              class="btn sm"
              aria-label={`Resume ${x.title}`}
              title="Resume"
              onClick={() => void resumeSaved(x.id)}
            >
              <Play />
              <span class="lbl">Resume</span>
            </button>
            <button
              type="button"
              class="btn sm lbl"
              onClick={() => void copyText(x.resumeCommand, 'Command copied')}
            >
              Copy command
            </button>
          </div>
        </div>
      ))}
      <span class="grow" />
      <div class="rail-foot">
        <button
          type="button"
          class={s.view === 'settings' ? 'settings on' : 'settings'}
          onClick={() => set({ view: 'settings' })}
          title="Settings"
        >
          <Gear />
          <span class="lbl">Settings</span>
        </button>
        <PanelToggle id="rail" name="sessions panel" side="left" keys="Ctrl Shift E" />
      </div>
    </nav>
  )
}
