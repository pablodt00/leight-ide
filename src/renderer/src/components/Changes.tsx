import { Component, Fragment } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { parsePatch } from '../diff'
import { Banner, Spinner } from './common'
import { openChanged } from '../editor'
import { changesFor, errorText, sameFiles, useStore } from '../store'
import { PanelToggle, Splitter } from './Splitter'
import type { Note } from '../review'
import { sendReviewNotes } from '../actions'
import type { ChangedFile, FileDiff } from '../../../shared/api'

const MAX_LINES = 1500 // more than this is shown on request: a huge diff would freeze the window

// Inline review comments: when given, each code line gets a "+" button that opens a note box.
export interface Notes {
  list: Note[]
  save: (n: Note) => void
  remove: (n: Note) => void
}

function DiffBody(props: { diff: FileDiff; file?: ChangedFile; notes?: Notes }) {
  const { diff, file, notes } = props
  const [limit, setLimit] = useState(MAX_LINES)
  const [draft, setDraft] = useState<number | null>(null) // index of the line being commented
  const lines = useMemo(() => parsePatch(diff.patch), [diff.patch])
  if (diff.binary) return <p class="empty pad">Binary file</p>
  if (diff.tooLarge) return <p class="empty pad">Too large to show</p>
  if (!lines.length)
    return (
      <p class="empty pad">
        {file?.status === 'R'
          ? `Renamed from ${file.oldPath ?? 'another path'}, no content changes`
          : file?.status === 'M'
            ? 'Mode changed, no content changes'
            : 'No changes'}
      </p>
    )
  return (
    <div class="diff" role="region" aria-label={`Diff of ${diff.path}`}>
      {lines.slice(0, limit).map((l, i) => {
        const canNote =
          notes && l.no !== null && (l.kind === 'add' || l.kind === 'del' || l.kind === 'ctx')
        const mk = (text: string): Note => ({
          file: diff.path,
          line: l.no!,
          removed: l.kind === 'del',
          code: l.text,
          text,
        })
        const note = canNote
          ? notes.list.find(
              (n) => n.file === diff.path && n.line === l.no && n.removed === (l.kind === 'del'),
            )
          : undefined
        return (
          <Fragment key={i}>
            <div class={`ln ${l.kind}`}>
              {notes && (
                <button
                  type="button"
                  class="cbtn"
                  hidden={!canNote}
                  aria-label={`Comment on line ${l.no}`}
                  onClick={() => setDraft(i)}
                >
                  +
                </button>
              )}
              <i aria-hidden="true">{l.no ?? ''}</i>
              <span class="sign" aria-hidden="true">
                {l.kind === 'add' ? '+' : l.kind === 'del' ? '-' : ''}
              </span>
              <span class="code">{l.text || ' '}</span>
              {l.kind === 'add' && <span class="sr">added</span>}
              {l.kind === 'del' && <span class="sr">removed</span>}
            </div>
            {note && draft !== i && (
              <div class="note">
                <span class="grow">{note.text}</span>
                <button type="button" class="btn sm" onClick={() => setDraft(i)}>
                  Edit
                </button>
                <button type="button" class="btn sm" onClick={() => notes!.remove(note)}>
                  Remove
                </button>
              </div>
            )}
            {canNote && draft === i && (
              <form
                class="note"
                onSubmit={(e) => {
                  e.preventDefault()
                  const t = new FormData(e.currentTarget as HTMLFormElement).get('t')
                  if (typeof t === 'string' && t.trim()) notes.save(mk(t.trim()))
                  else if (note) notes.remove(note)
                  setDraft(null)
                }}
              >
                <textarea
                  name="t"
                  class="grow"
                  rows={2}
                  aria-label={`Comment on line ${l.no}`}
                  defaultValue={note?.text ?? ''}
                  ref={(el) => el?.focus()}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setDraft(null)
                    else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey))
                      e.currentTarget.form?.requestSubmit()
                  }}
                />
                <button type="submit" class="btn sm">
                  Save
                </button>
                <button type="button" class="btn sm" onClick={() => setDraft(null)}>
                  Cancel
                </button>
              </form>
            )}
          </Fragment>
        )
      })}
      {lines.length > limit && (
        <button type="button" class="btn sm more" onClick={() => setLimit(limit + 5000)}>
          Show {Math.min(5000, lines.length - limit)} more lines ({lines.length - limit} hidden)
        </button>
      )}
    </div>
  )
}

// Re-renders only for a different diff object (useDiff keeps the old one when nothing changed).
export class DiffLines extends Component<{ diff: FileDiff; file?: ChangedFile; notes?: Notes }> {
  shouldComponentUpdate(n: { diff: FileDiff; file?: ChangedFile; notes?: Notes }) {
    return (
      n.diff !== this.props.diff ||
      n.file?.status !== this.props.file?.status ||
      n.notes?.list !== this.props.notes?.list
    )
  }
  render() {
    return <DiffBody key={this.props.diff.path} {...this.props} />
  }
}

export const statusColor = (s: string) =>
  s === 'A' || s === '?' ? 'ok' : s === 'D' ? 'bad' : 'warn'

export function counts(f: { added: number | null; removed: number | null }) {
  if (f.added === null) return 'binary'
  return (
    [f.added ? `+${f.added}` : '', f.removed ? `−${f.removed}` : ''].filter(Boolean).join(' ') ||
    '0'
  )
}

// Loads one file's diff through `load`; shows the states a diff can be in. `source` says whose
// diff it is (a session, a duel side): a diff from another source or path is never shown, and
// when a reload brings the same patch the previous object is kept so nothing re-renders.
export function useDiff(
  load: (path: string) => Promise<FileDiff>,
  path: string | null,
  dep: unknown,
  source: string | null,
) {
  const key = path === null ? '' : `${source}\0${path}`
  const [st, setSt] = useState<{ key: string; diff: FileDiff | null; err: string | null }>({
    key: '',
    diff: null,
    err: null,
  })
  useEffect(() => {
    if (!path) return
    let live = true
    load(path).then(
      (d) =>
        live &&
        setSt((p) =>
          p.key === key &&
          p.diff?.patch === d.patch &&
          p.diff.binary === d.binary &&
          p.diff.tooLarge === d.tooLarge
            ? p
            : { key, diff: d, err: null },
        ),
      (e) => live && setSt({ key, diff: null, err: errorText(e) }),
    )
    return () => {
      live = false
    }
  }, [key, dep])
  return st.key === key ? { diff: st.diff, err: st.err } : { diff: null, err: null }
}

export function FileList(props: {
  files: ChangedFile[]
  selected: string | null
  onSelect: (p: string) => void
  onEdit?: (p: string) => void // adds an Edit button and opens on double click
  pick?: { on: (p: string) => boolean; label: (p: string) => string; toggle: (p: string) => void }
}) {
  return (
    <ul class="files">
      {props.files.map((f) => (
        <li key={f.path} class={props.onEdit ? 'edit' : props.pick ? 'pick' : undefined}>
          {props.pick && (
            <input
              type="checkbox"
              aria-label={props.pick.label(f.path)}
              checked={props.pick.on(f.path)}
              onChange={() => props.pick!.toggle(f.path)}
            />
          )}
          <button
            type="button"
            class={f.path === props.selected ? 'row mono on' : 'row mono'}
            onClick={() => props.onSelect(f.path)}
            onDblClick={() => f.status !== 'D' && props.onEdit?.(f.path)}
            aria-current={f.path === props.selected}
            title={f.oldPath ? `${f.oldPath} → ${f.path}` : f.path}
          >
            <span class={statusColor(f.status)} aria-label={`status ${f.status}`}>
              {f.status}
            </span>
            <span class="trunc grow">{f.path}</span>
            <span class="muted">{counts(f)}</span>
          </button>
          {props.onEdit && (
            <button
              type="button"
              class="btn sm"
              disabled={f.status === 'D'}
              title={f.status === 'D' ? 'Deleted files cannot be opened' : 'Open in the editor'}
              aria-label={`Edit ${f.path}`}
              onClick={() => props.onEdit?.(f.path)}
            >
              Edit
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}

export function ChangesPanel(props: {
  sessionId: string | null
  actions?: preact.ComponentChildren
}) {
  const tick = useStore((s) => s.tick)
  const [files, setFiles] = useState<ChangedFile[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [path, setPath] = useState<string | null>(null)
  const [hidden, setHidden] = useState<string | null>(null) // an error the user dismissed
  const [notes, setNotes] = useState<Note[]>([])
  useEffect(() => setNotes([]), [props.sessionId])
  const same = (a: Note, b: Note) =>
    a.file === b.file && a.line === b.line && a.removed === b.removed
  const noteApi: Notes | undefined = props.sessionId
    ? {
        list: notes,
        save: (n) => setNotes((l) => [...l.filter((x) => !same(x, n)), n]),
        remove: (n) => setNotes((l) => l.filter((x) => !same(x, n))),
      }
    : undefined
  useEffect(() => {
    let live = true
    changesFor(props.sessionId).then(
      (f) => {
        if (!live) return
        setFiles((old) => (old && sameFiles(old, f) ? old : f))
        setErr(null)
        setPath((p) => (p && f.some((x) => x.path === p) ? p : (f[0]?.path ?? null)))
      },
      (e) => live && setErr(errorText(e)),
    )
    return () => {
      live = false
    }
  }, [props.sessionId, tick])
  // The same path can change content without changing its counts, so a tick reloads the diff;
  // an identical patch keeps the old object and costs no render.
  const { diff, err: diffErr } = useDiff(
    (p) => window.leight.changes.diff(props.sessionId, p),
    path,
    tick,
    props.sessionId,
  )
  const error = err ?? diffErr
  const edit = (p: string) => void openChanged(props.sessionId, p)
  const cur = files?.find((f) => f.path === path)
  return (
    <>
      <Splitter id="aside" dir={-1} label="Resize the changes panel" />
      <aside class="pane aside">
        <div class="head">
          <b>Changes</b>
          <span class="grow" />
          {props.actions}
          <PanelToggle id="aside" name="changes panel" side="right" keys="Ctrl Shift B" />
        </div>
        {error && error !== hidden && (
          <Banner area="changes" text={error} onDismiss={() => setHidden(error)} />
        )}
        {files === null && !err ? (
          <div class="pad">
            <Spinner />
          </div>
        ) : files?.length === 0 ? (
          <p class="empty pad">No changes yet.</p>
        ) : (
          files && (
            <>
              <FileList files={files} selected={path} onSelect={setPath} onEdit={edit} />
              <div class="mono muted pathbar">
                <span class="trunc grow">{path}</span>
                {path && cur?.status !== 'D' && (
                  <button type="button" class="btn sm" onClick={() => edit(path)}>
                    Edit
                  </button>
                )}
              </div>
              {props.sessionId && notes.length > 0 && (
                <div class="pathbar row-gap">
                  <span class="grow">
                    {notes.length} comment{notes.length === 1 ? '' : 's'}
                  </span>
                  <button type="button" class="btn sm" onClick={() => setNotes([])}>
                    Clear
                  </button>
                  <button
                    type="button"
                    class="btn sm"
                    onClick={() =>
                      void sendReviewNotes(props.sessionId!, notes).then((ok) => ok && setNotes([]))
                    }
                  >
                    Send to agent
                  </button>
                </div>
              )}
              <div class="scroll">
                {diff ? (
                  <DiffLines diff={diff} file={cur} notes={noteApi} />
                ) : (
                  !diffErr && <Spinner />
                )}
              </div>
            </>
          )
        )}
      </aside>
    </>
  )
}
