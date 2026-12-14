import { useEffect, useRef, useState } from 'preact/hooks'
import { Close } from '../icons'
import { saveSkillDefaults } from '../actions'
import { errorText, set, shallow, useStore } from '../store'
import { filterSkills, isValidSkill, moveSkill, splitSkill, toggleSkill } from '../skills'
import { Spinner } from './common'

type Menu = null | 'add' | 'save'

// "Start with": the skills typed in front of the first prompt, in order. The first runs as the command.
export function SkillPicker() {
  const s = useStore(
    (x) => ({ skillsChosen: x.skillsChosen, skillDefaults: x.skillDefaults }),
    shallow,
  )
  const chosen = s.skillsChosen ?? []
  const [menu, setMenu] = useState<Menu>(null)
  const [all, setAll] = useState<string[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const addBtn = useRef<HTMLButtonElement>(null)
  const saveBtn = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)

  const setChosen = (l: string[]) => set({ skillsChosen: l })
  const load = (force: boolean) => {
    setLoading(true)
    setErr(null)
    window.leight.skills.list(force).then(
      (l) => {
        setAll(l)
        setLoading(false)
      },
      (e) => {
        setErr(errorText(e))
        setLoading(false)
      },
    )
  }
  const close = () => {
    ;(menu === 'save' ? saveBtn : addBtn).current?.focus()
    setMenu(null)
  }
  const openAdd = () => {
    if (menu === 'add') return close()
    setMenu('add')
    setQ('')
    if (!all && !loading) load(false)
  }

  useEffect(() => {
    if (menu === 'add') input.current?.focus() // once, when the menu opens
  }, [menu])
  useEffect(() => {
    if (!menu) return
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setMenu(null)
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [menu])

  const name = q.trim()
  const shown = filterSkills(all ?? [], q)
  const canCustom = isValidSkill(name) && !(all ?? []).includes(name)
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      close()
    } else if (e.key === 'Enter' && menu === 'add' && e.target instanceof HTMLInputElement) {
      e.preventDefault()
      if (all?.includes(name)) setChosen(toggleSkill(chosen, name))
      else if (shown.length === 1) setChosen(toggleSkill(chosen, shown[0]!))
      else if (canCustom && !chosen.includes(name)) setChosen([...chosen, name])
    }
  }
  const move = (i: number, dir: -1 | 1) => {
    const n = chosen[i]!
    setChosen(moveSkill(chosen, i, dir))
    // moving a node in the DOM drops focus; put it back on the same chip once it has rendered
    setTimeout(() => {
      const c = [...(box.current?.querySelectorAll<HTMLElement>('[data-chip]') ?? [])].find(
        (el) => el.dataset.chip === n,
      )
      const b = c?.querySelector<HTMLElement>(
        dir < 0 ? '.mv-l:not(:disabled)' : '.mv-r:not(:disabled)',
      )
      ;(b ?? c?.querySelector<HTMLElement>('.mv:not(:disabled)'))?.focus()
    }, 40)
  }
  const d = s.skillDefaults

  return (
    <div class="skillpick" ref={box} onKeyDown={onKey}>
      <div class="skillrow">
        <span class="skilllabel">Start with</span>
        {chosen.map((n, i) => (
          <span class="chip mono skillchip" key={n} data-chip={n}>
            <button
              type="button"
              class="mv mv-l"
              aria-label={`Move ${n} left`}
              disabled={i === 0}
              onClick={() => move(i, -1)}
            >
              ‹
            </button>
            /{n}
            <button
              type="button"
              class="mv mv-r"
              aria-label={`Move ${n} right`}
              disabled={i === chosen.length - 1}
              onClick={() => move(i, 1)}
            >
              ›
            </button>
            <button
              type="button"
              class="icon-btn skillx"
              aria-label={`Remove ${n}`}
              onClick={() => setChosen(chosen.filter((x) => x !== n))}
            >
              <Close />
            </button>
          </span>
        ))}
        <button
          type="button"
          class="btn sm"
          ref={addBtn}
          aria-haspopup="dialog"
          aria-expanded={menu === 'add'}
          onClick={openAdd}
        >
          Add skill
        </button>
        <button
          type="button"
          class="btn sm"
          ref={saveBtn}
          aria-haspopup="menu"
          aria-expanded={menu === 'save'}
          onClick={() => (menu === 'save' ? close() : setMenu('save'))}
        >
          Save as default
        </button>
      </div>
      <p class="muted small">
        Typed in front of your prompt as /name. The first runs as the command; the others are named
        in the same message for Claude to use.
      </p>
      {menu === 'add' && (
        <div class="branch-menu skill-menu" role="dialog" aria-label="Add skill">
          <input
            data-autofocus
            ref={input}
            placeholder="Find a skill or type a name"
            aria-label="Find a skill"
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
          />
          {loading && (
            <p class="muted pad-s skillwait">
              <Spinner /> Reading skills…
            </p>
          )}
          {err && (
            <div class="branch-err" role="alert">
              {err}{' '}
              <button type="button" class="btn sm" onClick={() => load(false)}>
                Retry
              </button>
            </div>
          )}
          <ul role="listbox" aria-multiselectable="true" aria-label="Skills">
            {shown.map((n) => {
              const on = chosen.includes(n)
              const p = splitSkill(n)
              return (
                <li key={n} role="presentation">
                  <button
                    type="button"
                    role="option"
                    aria-selected={on}
                    class={on ? 'on mono' : 'mono'}
                    onClick={() => setChosen(toggleSkill(chosen, n))}
                  >
                    <span class="tick" aria-hidden="true">
                      {on ? '✓' : ''}
                    </span>
                    <span class="muted">{p.prefix}</span>
                    {p.name}
                  </button>
                </li>
              )
            })}
            {all && shown.length === 0 && !canCustom && (
              <li role="presentation" class="muted pad-s">
                No matching skills
              </li>
            )}
          </ul>
          {canCustom && (
            <button
              type="button"
              class="create"
              onClick={() => setChosen(chosen.includes(name) ? chosen : [...chosen, name])}
            >
              Add <b class="mono">/{name}</b>
            </button>
          )}
          <div class="skillfoot">
            <button type="button" class="btn sm" disabled={loading} onClick={() => load(true)}>
              Refresh
            </button>
            <button type="button" class="btn sm" onClick={close}>
              Done
            </button>
          </div>
        </div>
      )}
      {menu === 'save' && (
        <div class="branch-menu skill-menu save-menu" role="menu" aria-label="Save as default">
          <ul>
            {(
              [
                ['For all projects', 'global', false],
                ['For this project', 'project', false],
                ...(d?.project ? [['Use the global default here', 'project', true]] : []),
              ] as [string, 'global' | 'project', boolean][]
            ).map(([label, scope, reset]) => (
              <li key={label} role="presentation">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close()
                    void saveSkillDefaults(scope, reset)
                  }}
                >
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
