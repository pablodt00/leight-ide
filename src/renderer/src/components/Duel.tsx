import { useEffect, useState } from 'preact/hooks'
import { askConfirm, errorText, fail, get, notify, select, set, useStore } from '../store'
import type { ChangedFile, Duel, DuelSide } from '../../../shared/api'
import { discardDuel } from '../actions'
import { Close } from '../icons'
import { Banner, Spinner } from './common'
import { counts, DiffLines, FileList, useDiff } from './Changes'
import { TerminalView } from './Terminal'
import {
  bySide,
  prunePicks,
  clearSide,
  pickSummary,
  pickCounts,
  takeAll,
  togglePick,
  type Picks,
} from '../picks'

function elapsed(sec: number): string {
  return sec < 60 ? `${Math.round(sec)} s` : `${Math.round(sec / 60)} min`
}

function Side(props: {
  duel: Duel
  side: 'a' | 'b'
  onKeep: () => void
  busy: boolean
  picks: Picks
  setPicks: (f: (p: Picks) => Picks) => void
}) {
  const { duel, side } = props
  const d: DuelSide = duel[side]
  const live = d.session.state === 'working' || d.session.state === 'waiting'
  const [path, setPath] = useState<string | null>(null)
  // null = follow the agent (terminal while it runs, diff when it is done); a click pins the choice
  const [pinned, setPinned] = useState<boolean | null>(null)
  const showTerm = pinned ?? live
  const files = d.files
  const name = `Claude ${side.toUpperCase()}`
  const cur = path && files.some((f) => f.path === path) ? path : (files[0]?.path ?? null)
  // reload when this side's file list or its agent's state changes
  const fileKey = `${d.session.state}:${files.map((f) => `${f.path}${f.status}${f.added}${f.removed}`).join()}`
  const { diff, err } = useDiff(
    (p) => window.leight.duel.diff(duel.id, side, p),
    showTerm ? null : cur,
    fileKey,
    `${duel.id}:${side}`,
  )
  const [hidden, setHidden] = useState<string | null>(null)
  return (
    <section class="pane grow duel-side">
      <div class="head">
        <b>Claude {side.toUpperCase()}</b>
        <span class="muted">
          {live
            ? 'running'
            : `+${d.added} −${d.removed}${d.seconds !== null ? `, ${elapsed(d.seconds)}` : ''}`}
        </span>
        <span class="grow" />
        <button
          type="button"
          class="btn sm"
          disabled={live || files.length === 0}
          onClick={() =>
            props.setPicks((p) =>
              takeAll(
                p,
                files.map((f) => f.path),
                side,
              ),
            )
          }
        >
          Take all
        </button>
        <button
          type="button"
          class="btn sm"
          disabled={!Object.values(props.picks).includes(side)}
          onClick={() => props.setPicks((p) => clearSide(p, side))}
        >
          Clear
        </button>
        <button
          type="button"
          class="btn sm"
          aria-pressed={showTerm}
          onClick={() => setPinned(!showTerm)}
        >
          {showTerm ? 'Show diff' : 'Show terminal'}
        </button>
        <button type="button" class="btn sm" disabled={live || props.busy} onClick={props.onKeep}>
          Keep this one
        </button>
      </div>
      <div class="mono muted small wt" title="Worktree">
        {d.session.worktree ?? d.session.cwd}
      </div>
      {showTerm ? (
        <TerminalView key={d.session.id} sessionId={d.session.id} />
      ) : (
        <>
          {err && err !== hidden && (
            <Banner area="changes" text={err} onDismiss={() => setHidden(err)} />
          )}
          {files.length === 0 ? (
            <p class="empty pad">No changes.</p>
          ) : (
            <>
              <FileList
                files={files}
                selected={cur}
                onSelect={setPath}
                pick={{
                  on: (p) => props.picks[p] === side,
                  label: () => `Take this file from ${name}`,
                  toggle: (p) => props.setPicks((x) => togglePick(x, p, side)),
                }}
              />
              <div class="mono muted pathbar">{cur}</div>
              <div class="scroll">
                {diff ? (
                  <DiffLines diff={diff} file={files.find((f) => f.path === cur)} />
                ) : (
                  !err && <Spinner />
                )}
              </div>
            </>
          )}
        </>
      )}
    </section>
  )
}

function preview(files: ChangedFile[]) {
  return (
    <ul class="plain mono">
      {files.map((f) => (
        <li key={f.path}>
          {f.status} {f.path} <span class="muted">{counts(f)}</span>
        </li>
      ))}
    </ul>
  )
}

export function DuelView(props: { duelId: string }) {
  const duel = useStore((s) => s.duels[props.duelId])
  const [error, setError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [picks, setPicks] = useState<Picks>({})
  // picks for files that left a side's list (the agent changed them again) are dropped
  useEffect(() => {
    if (duel)
      setPicks((p) =>
        prunePicks(p, { a: duel.a.files.map((f) => f.path), b: duel.b.files.map((f) => f.path) }),
      )
  }, [duel])
  useEffect(() => {
    window.leight.duel.get(props.duelId).then(
      (d) => set({ duels: { ...get().duels, [d.id]: d } }),
      (e) => fail('agent', e),
    )
  }, [props.duelId])
  if (!duel)
    return (
      <main class="pane grow pad">
        <Banner area="agent" />
        <Spinner />
      </main>
    )
  const keep = async (side: 'a' | 'b') => {
    const d = duel[side]
    const ok = await askConfirm({
      title: `Keep Claude ${side.toUpperCase()}?`,
      body: (
        <>
          <p>
            These changes (+{d.added} −{d.removed}) are applied to “{duel.a.session.branch}”. Both
            worktrees are removed afterwards.
          </p>
          {preview(d.files)}
        </>
      ),
      confirm: 'Keep this one',
    })
    if (!ok) return
    setBusy(true)
    setError(null)
    setConflict(null)
    try {
      const r = await window.leight.duel.keep(duel.id, side)
      if (!r.ok) setConflict(r.conflict)
    } catch (e) {
      setError(errorText(e))
    }
    setBusy(false)
  }
  const apply = async () => {
    const g = bySide(picks)
    const list = (side: 'a' | 'b') =>
      g[side].length > 0 && (
        <>
          <p>From Claude {side.toUpperCase()}:</p>
          <ul class="plain mono">
            {g[side].map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </>
      )
    const ok = await askConfirm({
      title: 'Apply chosen files?',
      body: (
        <>
          {list('a')}
          {list('b')}
          <p>Both worktrees are removed afterwards.</p>
        </>
      ),
      confirm: 'Apply chosen files',
    })
    if (!ok) return
    setBusy(true)
    setError(null)
    setConflict(null)
    try {
      const r = await window.leight.duel.keepFiles(duel.id, picks)
      if (!r.ok) setConflict(r.conflict)
    } catch (e) {
      setError(errorText(e))
    }
    setBusy(false)
  }
  const working = [duel.a, duel.b].some(
    (x) => x.session.state === 'working' || x.session.state === 'waiting',
  )
  const combine = async () => {
    const ok = await askConfirm({
      title: 'Combine both results?',
      body: 'Both agents stop and the duel closes. A new chat opens with your original prompt and both results, so Claude can write the final change. Nothing is applied to your folder until Claude does it in that chat.',
      confirm: 'Combine',
    })
    if (!ok) return
    setBusy(true)
    setError(null)
    try {
      const s = await window.leight.duel.merge(duel.id)
      set({
        sessions: get().sessions.some((x) => x.id === s.id)
          ? get().sessions
          : [...get().sessions, s],
      })
      select(s.id)
      notify('The duel was closed. Claude is combining both results in a new chat.')
    } catch (e) {
      setError(errorText(e))
    }
    setBusy(false)
  }
  const discard = async () => {
    const e = await discardDuel(duel.id)
    if (e) setError(e)
  }
  return (
    <div class="duel grow">
      <div class="pane head duelhead">
        <b>Agent duel</b>
        <span class="muted trunc grow">{duel.prompt}</span>
        <button
          type="button"
          class="btn sm"
          disabled={working || busy}
          title={working ? 'Wait until both agents have finished' : undefined}
          onClick={() => void combine()}
        >
          Combine with Claude
        </button>
        <button type="button" class="btn sm" onClick={() => void discard()}>
          Discard both
        </button>
      </div>
      {duel.dirty && (
        <div class="banner warn" role="alert">
          You had uncommitted changes. They are not part of this duel.
        </div>
      )}
      {error && <Banner area="agent" text={error} onDismiss={() => setError(null)} />}
      {conflict && (
        <div class="banner error" role="alert">
          <span class="banner-text">
            The winner could not be applied cleanly. Both worktrees were kept so nothing is lost.
            <pre class="raw">{conflict}</pre>
          </span>
          <button
            type="button"
            class="icon-btn"
            aria-label="Dismiss"
            onClick={() => setConflict(null)}
          >
            <Close />
          </button>
        </div>
      )}
      <div class="duel-cols">
        <Side
          duel={duel}
          side="a"
          busy={busy}
          onKeep={() => void keep('a')}
          picks={picks}
          setPicks={(f) => setPicks(f)}
        />
        <Side
          duel={duel}
          side="b"
          busy={busy}
          onKeep={() => void keep('b')}
          picks={picks}
          setPicks={(f) => setPicks(f)}
        />
      </div>
      <div class="pane head duelfoot">
        <span class="muted grow" role="status">
          {pickCounts(picks).a + pickCounts(picks).b === 0
            ? 'Tick files to take from each side.'
            : pickSummary(picks)}
        </span>
        <button
          type="button"
          class="btn pri sm"
          disabled={busy || working || pickCounts(picks).a + pickCounts(picks).b === 0}
          onClick={() => void apply()}
        >
          Apply chosen files
        </button>
      </div>
    </div>
  )
}
