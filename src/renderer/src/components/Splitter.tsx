import { useRef } from 'preact/hooks'
import { togglePanel } from '../actions'
import { Sidebar } from '../icons'
import { useStore } from '../store'
import {
  PANELS,
  clampWidth,
  keyWidth,
  resetWidth,
  setWidth,
  widthOf,
  type PanelId,
} from '../panels'

// A thin vertical handle between two panes. dir is 1 when the panel sits left of the handle
// (dragging right grows it) and -1 when it sits right of it. Width changes are written to a CSS
// variable, at most once per frame; nothing goes through the store while dragging.
export function Splitter(props: { id: PanelId; dir: 1 | -1; label: string }) {
  const { id, dir } = props
  const spec = PANELS[id]
  const el = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; w: number; raf: number; next: number } | null>(null)
  const show = (w: number) => el.current?.setAttribute('aria-valuenow', String(w))
  // false = cancelled: the width goes back to what it was before the drag
  const end = (commit: boolean) => {
    const d = drag.current
    if (!d) return
    cancelAnimationFrame(d.raf)
    drag.current = null
    el.current?.classList.remove('drag')
    show(setWidth(id, commit ? d.next : d.w, commit))
  }
  const panel = () =>
    (dir === 1 ? el.current?.previousElementSibling : el.current?.nextElementSibling) as
      HTMLElement | null | undefined
  return (
    <div
      ref={el}
      class="split"
      role="separator"
      aria-orientation="vertical"
      aria-label={props.label}
      aria-valuemin={spec.min}
      aria-valuemax={spec.max}
      aria-valuenow={widthOf(id)}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        const w = panel()?.offsetWidth ?? widthOf(id)
        drag.current = { x: e.clientX, w: clampWidth(w, spec), raf: 0, next: w }
        el.current?.classList.add('drag')
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        d.next = d.w + (e.clientX - d.x) * dir
        if (!d.raf)
          d.raf = requestAnimationFrame(() => {
            d.raf = 0
            show(setWidth(id, d.next, false))
          })
      }}
      onPointerUp={() => end(true)}
      onPointerCancel={() => end(false)}
      onLostPointerCapture={() => el.current?.classList.remove('drag')}
      onDblClick={() => {
        resetWidth(id)
        show(spec.def)
      }}
      onKeyDown={(e) => {
        const w = keyWidth(e.key, panel()?.offsetWidth ?? widthOf(id), spec, dir)
        if (w === null) return
        e.preventDefault()
        show(setWidth(id, w, true))
      }}
    />
  )
}

// Icon button that hides or shows a panel. Parents re-render with the store, so the label stays current.
export function PanelToggle(props: {
  id: PanelId
  name: string
  side: 'left' | 'right'
  keys?: string
}) {
  const hidden = useStore((s) => s.collapsed[props.id])
  const text = `${hidden ? 'Show' : 'Hide'} ${props.name}`
  return (
    <button
      type="button"
      class="icon-btn"
      aria-label={text}
      aria-expanded={!hidden}
      title={props.keys ? `${text} (${props.keys})` : text}
      onClick={() => togglePanel(props.id)}
    >
      <Sidebar side={props.side} />
    </button>
  )
}
