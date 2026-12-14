import { useEffect, useRef } from 'preact/hooks'
import { Component, type ComponentChildren } from 'preact'
import { Close } from '../icons'
import { setError, useStore, type ErrorArea } from '../store'

const FOCUSABLE =
  'button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), select, [tabindex]:not([tabindex="-1"])'

// Dialog shell: role=dialog, Esc closes, Tab stays inside, focus returns to where it was.
export function Modal(props: {
  label: string
  onClose: () => void
  children: ComponentChildren
  class?: string
}) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const el = box.current!
    ;(
      el.querySelector<HTMLElement>('[data-autofocus]') ??
      el.querySelector<HTMLElement>(FOCUSABLE) ??
      el
    ).focus()
    return () => prev?.focus?.()
  }, [])
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      props.onClose()
    } else if (e.key === 'Tab') {
      const items = [...box.current!.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (!items.length) return
      const first = items[0]!
      const last = items[items.length - 1]!
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
  }
  return (
    <div class="backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div
        class={`modal ${props.class ?? ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={props.label}
        tabIndex={-1}
        ref={box}
        onKeyDown={onKey}
      >
        {props.children}
      </div>
    </div>
  )
}

export function ConfirmHost() {
  const c = useStore((s) => s.confirm)
  if (!c) return null
  return (
    <Modal label={c.title} onClose={() => c.resolve(false)} class="confirm">
      <h2 class="modal-title">{c.title}</h2>
      <div class="modal-body">{c.body}</div>
      <div class="modal-actions">
        <button type="button" class="btn" onClick={() => c.resolve(false)}>
          Cancel
        </button>
        <button
          type="button"
          class={c.danger ? 'btn danger' : 'btn pri'}
          data-autofocus
          onClick={() => c.resolve(true)}
        >
          {c.confirm}
        </button>
      </div>
    </Modal>
  )
}

// Shows the stored error of an area, or `text` when the parent keeps its own. Dismiss clears the
// stored one, or calls `onDismiss` for local text.
export function Banner(props: { area: ErrorArea; text?: string; onDismiss?: () => void }) {
  const stored = useStore((s) => s.errors[props.area])
  const text = props.text ?? stored
  if (!text) return null
  return (
    <div class="banner error" role="alert">
      <span class="banner-text">{text}</span>
      <button
        type="button"
        class="icon-btn"
        aria-label="Dismiss"
        onClick={props.onDismiss ?? (() => setError(props.area, null))}
      >
        <Close />
      </button>
    </div>
  )
}

// A render error shows a message instead of a blank window.
export class ErrorBoundary extends Component<
  { children: ComponentChildren },
  { error: string | null }
> {
  state = { error: null as string | null }
  static getDerivedStateFromError(e: unknown) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
  render() {
    if (this.state.error === null) return this.props.children
    return (
      <main class="pane grow">
        <Empty title="Something went wrong in this view" hint={this.state.error}>
          <button type="button" class="btn pri" onClick={() => this.setState({ error: null })}>
            Reload view
          </button>
        </Empty>
      </main>
    )
  }
}

export const Spinner = () => <span class="spinner" role="status" aria-label="Loading" />

export function Dot(props: { state: string }) {
  const c = props.state === 'waiting' ? 'warn' : props.state === 'working' ? 'ok' : 'mute'
  return <span class={`dot ${c}`} aria-hidden="true" />
}

export const stateLabel = (s: string): string =>
  s === 'waiting'
    ? 'waiting for you'
    : s === 'working'
      ? 'working'
      : s === 'exited'
        ? 'exited'
        : 'idle'

export function Empty(props: { title: string; hint?: string; children?: ComponentChildren }) {
  return (
    <div class="center">
      <h1>{props.title}</h1>
      {props.hint && <p>{props.hint}</p>}
      {props.children}
    </div>
  )
}
