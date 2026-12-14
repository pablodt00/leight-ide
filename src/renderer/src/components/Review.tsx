import { useState } from 'preact/hooks'
import { closeReview, dismissFinding, restoreFinding, runReview, sendFinding } from '../actions'
import { useStore } from '../store'
import { Spinner } from './common'
import { Splitter } from './Splitter'
import type { FindingItem } from '../review'
import type { Finding } from '../../../shared/api'

const sev: Record<Finding['severity'], [string, string]> = {
  high: ['High risk', 'bad'],
  medium: ['Medium', 'warn'],
  low: ['Low', 'muted'],
  check: ['Check', 'warn'],
}

const clock = (t: number) =>
  new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })

function Card(props: { sessionId: string; it: FindingItem }) {
  const { sessionId, it } = props
  const [label, color] = sev[it.f.severity]
  return (
    <div class={it.sentAt !== null || it.dismissed ? 'card dim' : 'card'}>
      <div class="finding-head">
        <b class={color}>{label}</b>
        <span class="mono muted">
          {it.f.file}
          {it.f.line !== null && `, line ${it.f.line}`}
        </span>
        {it.fresh && <span class="chip new">New</span>}
        {it.sentAt !== null && <span class="chip sent">Sent {clock(it.sentAt)}</span>}
      </div>
      <p>{it.f.text}</p>
      <div class="row-gap">
        {it.dismissed ? (
          <button type="button" class="btn sm" onClick={() => restoreFinding(sessionId, it.id)}>
            Restore
          </button>
        ) : (
          <>
            <button type="button" class="btn sm" onClick={() => void sendFinding(sessionId, it)}>
              {it.sentAt !== null ? 'Send again' : 'Send to Claude'}
            </button>
            <button type="button" class="btn sm" onClick={() => dismissFinding(sessionId, it.id)}>
              Dismiss
            </button>
          </>
        )}
      </div>
    </div>
  )
}

export function ReviewPanel(props: { sessionId: string }) {
  const r = useStore((s) => s.reviews[props.sessionId])
  const [showDismissed, setShowDismissed] = useState(false)
  if (!r) return null
  const open = r.items.filter((x) => !x.dismissed)
  const dismissed = r.items.filter((x) => x.dismissed)
  const sent = open.filter((x) => x.sentAt !== null).length
  return (
    <>
      <Splitter id="aside" dir={-1} label="Resize the review panel" />
      <aside class="pane aside">
        <div class="head">
          <b>Second opinion</b>
          <span class="chip">Claude</span>
          <span class="grow" />
          {r.items.length > 0 && (
            <span class="muted trunc">
              {open.length} finding{open.length === 1 ? '' : 's'}, {sent} sent
            </span>
          )}
          <button
            type="button"
            class="btn sm"
            disabled={r.status === 'loading'}
            onClick={() => void runReview(props.sessionId)}
          >
            Run again
          </button>
          <button type="button" class="btn sm" onClick={() => closeReview(props.sessionId)}>
            Close
          </button>
        </div>
        <div class="scroll pad cards">
          {r.status === 'loading' && (
            <p class="muted loading">
              <Spinner /> Claude is reviewing the changes in a read-only session…
            </p>
          )}
          {r.status === 'error' && (
            <div class="banner error" role="alert">
              <span class="banner-text">{r.error}</span>
              <button type="button" class="btn sm" onClick={() => void runReview(props.sessionId)}>
                Try again
              </button>
            </div>
          )}
          {r.raw && (
            <>
              <p class="muted">The answer could not be read as findings. Here it is as written.</p>
              <pre class="raw">{r.raw}</pre>
            </>
          )}
          {r.status === 'done' && !r.raw && r.items.length === 0 && (
            <p class="empty">No findings.</p>
          )}
          {r.status === 'done' && !r.raw && r.items.length > 0 && open.length === 0 && (
            <p class="empty">All findings dismissed.</p>
          )}
          {open.map((it) => (
            <Card key={it.id} sessionId={props.sessionId} it={it} />
          ))}
          {dismissed.length > 0 && (
            <>
              <button
                type="button"
                class="btn sm dismissed-toggle"
                aria-expanded={showDismissed}
                onClick={() => setShowDismissed((v) => !v)}
              >
                Dismissed ({dismissed.length})
              </button>
              {showDismissed &&
                dismissed.map((it) => <Card key={it.id} sessionId={props.sessionId} it={it} />)}
            </>
          )}
        </div>
      </aside>
    </>
  )
}
