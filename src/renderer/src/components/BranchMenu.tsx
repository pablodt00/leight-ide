import { useEffect, useRef, useState } from 'preact/hooks'
import { Branch } from '../icons'
import { changeBranch } from '../actions'
import { errorText } from '../store'

// The branch chip in the header: pick a branch, or type a new name to create one.
export function BranchMenu(props: { current: string }) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<string[]>([])
  const [q, setQ] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  // closing from the keyboard or by choosing returns focus to the chip
  const close = () => {
    setOpen(false)
    btn.current?.focus()
  }

  useEffect(() => {
    if (!open) return
    window.leight.git.branches().then(
      (b) => setList(b.branches),
      (e) => setErr(errorText(e)),
    )
    input.current?.focus() // once, when the menu opens
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [open])

  const name = q.trim()
  const shown = list.filter((b) => b.toLowerCase().includes(name.toLowerCase()))
  const canCreate = name !== '' && !list.includes(name)
  const pick = async (b: string, create: boolean) => {
    if (!create && b === props.current) return close()
    setBusy(true)
    const e = await changeBranch(b, create)
    setBusy(false)
    if (e) setErr(e)
    else close()
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      close()
    } else if (e.key === 'Enter' && !busy) {
      if (shown.length === 1 && !canCreate) void pick(shown[0]!, false)
      else if (canCreate && shown.length === 0) void pick(name, true)
    }
  }

  return (
    <div
      class="branch"
      ref={box}
      onKeyDown={onKey}
      onFocusOut={(e) => {
        // Tab (or a click) moving focus out of the menu closes it
        const to = e.relatedTarget as Node | null
        if (open && to && !box.current?.contains(to)) setOpen(false)
      }}
    >
      <button
        type="button"
        ref={btn}
        class="chip mono branch-btn"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Switch branch"
        onClick={() => {
          // reset here, not in the effect: an effect can run after the first keystrokes and wipe them
          setQ('')
          setErr(null)
          setOpen(!open)
        }}
      >
        <Branch />
        {props.current}
      </button>
      {open && (
        <div class="branch-menu" role="dialog" aria-label="Switch branch">
          <input
            data-autofocus
            ref={input}
            placeholder="Find or create a branch"
            aria-label="Find or create a branch"
            value={q}
            onInput={(e) => setQ((e.target as HTMLInputElement).value)}
          />
          {err && (
            <p class="branch-err" role="alert">
              {err}
            </p>
          )}
          <ul role="listbox">
            {shown.map((b) => (
              <li key={b} role="presentation">
                <button
                  type="button"
                  role="option"
                  aria-selected={b === props.current}
                  disabled={busy}
                  class={b === props.current ? 'on mono' : 'mono'}
                  onClick={() => void pick(b, false)}
                >
                  {b}
                  {b === props.current && <span class="muted"> current</span>}
                </button>
              </li>
            ))}
            {shown.length === 0 && !canCreate && (
              <li role="presentation" class="muted pad-s">
                No branches
              </li>
            )}
          </ul>
          {canCreate && (
            <button
              type="button"
              class="create"
              disabled={busy}
              onClick={() => void pick(name, true)}
            >
              Create branch <b class="mono">{name}</b>
            </button>
          )}
        </div>
      )}
    </div>
  )
}
