import { useEffect, useState } from 'preact/hooks'
import { errorText, get, notify, set, shallow, useStore } from '../store'
import { refreshFormatSource } from '../actions'
import { MODEL_PRESETS, isPreset, validModel } from '../models'
import { Banner } from './common'
import type { Template } from '../templates'

type Kind = 'commit' | 'pr'
type Scope = 'global' | 'project'

function Toggle<T extends string>(props: {
  value: T
  options: Array<[T, string, boolean?]>
  onChange: (v: T) => void
  label: string
}) {
  return (
    <div class="seg small" role="group" aria-label={props.label}>
      {props.options.map(([v, name, disabled]) => (
        <button
          type="button"
          key={v}
          class={props.value === v ? 'tab on' : 'tab'}
          aria-pressed={props.value === v}
          disabled={disabled}
          onClick={() => props.onChange(v)}
        >
          {name}
        </button>
      ))}
    </div>
  )
}

// Unsaved text survives leaving the view (module state); a different project starts clean.
const kept: {
  root: string | null
  drafts: Record<string, string>
  iDrafts: Partial<Record<Scope, string>>
} = { root: null, drafts: {}, iDrafts: {} }

const CUSTOM = '__custom'
const INSTR_MAX = 8000

// Preset list plus "Custom…", which shows a text box for a full model id.
function ModelSelect(props: { label: string; value: string; onChange: (v: string) => void }) {
  const [custom, setCustom] = useState(!isPreset(props.value))
  return (
    <div class="model-pick">
      <select
        class="field"
        aria-label={props.label}
        value={custom ? CUSTOM : props.value}
        onChange={(e) => {
          const v = e.currentTarget.value
          setCustom(v === CUSTOM)
          if (v !== CUSTOM) props.onChange(v)
          else if (isPreset(props.value)) props.onChange('')
        }}
      >
        {MODEL_PRESETS.map(([v, name]) => (
          <option key={v} value={v}>
            {name}
          </option>
        ))}
        <option value={CUSTOM}>Custom…</option>
      </select>
      {custom && (
        <input
          class="field narrow"
          aria-label={`${props.label}, custom model id`}
          aria-invalid={!validModel(props.value)}
          placeholder="Full model id"
          value={props.value}
          onInput={(e) => props.onChange(e.currentTarget.value)}
        />
      )}
      {custom && !validModel(props.value) && (
        <small class="bad">Letters, digits and . _ : [ ] - only, up to 64 characters.</small>
      )}
    </div>
  )
}

export function SettingsView() {
  const s = useStore((x) => ({ project: x.project, settings: x.settings }), shallow)
  if (kept.root !== (s.project?.root ?? null)) {
    kept.root = s.project?.root ?? null
    kept.drafts = {}
    kept.iDrafts = {}
  }
  const [duel, setDuel] = useState(s.settings.duelModel)
  const [review, setReview] = useState(s.settings.reviewModel)
  const [polish, setPolish] = useState(s.settings.polish)
  const [kind, setKind] = useState<Kind>('pr')
  const [scope, setScope] = useState<Scope>(s.project ? 'project' : 'global')
  const [loaded, setLoaded] = useState<Record<string, string>>({})
  const [drafts, setDraftsState] = useState<Record<string, string>>(kept.drafts)
  const setDrafts = (f: (d: Record<string, string>) => Record<string, string>) =>
    setDraftsState((d) => (kept.drafts = f(d)))
  const [err, setErr] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [iScope, setIScope] = useState<Scope>(s.project ? 'project' : 'global')
  const [iLoaded, setILoaded] = useState<Partial<Record<Scope, string>>>({})
  const [iDrafts, setIDraftsState] = useState<Partial<Record<Scope, string>>>(kept.iDrafts)
  const setIDrafts = (f: (d: Partial<Record<Scope, string>>) => Partial<Record<Scope, string>>) =>
    setIDraftsState((d) => (kept.iDrafts = f(d)))
  useEffect(() => {
    if (iScope in iLoaded) return
    let live = true
    window.leight.instructions.get(iScope).then(
      (t) => live && setILoaded((l) => ({ ...l, [iScope]: t })),
      (e) => live && setErr(errorText(e)),
    )
    return () => {
      live = false
    }
  }, [iScope])
  // Always-included skills: shown as one line of names, saved as a list.
  const [aLoaded, setALoaded] = useState<Partial<Record<Scope, string>>>({})
  const [aDrafts, setADrafts] = useState<Partial<Record<Scope, string>>>({})
  useEffect(() => {
    if (iScope in aLoaded) return
    let live = true
    window.leight.skills.always(iScope).then(
      (l) => live && setALoaded((x) => ({ ...x, [iScope]: l.join(' ') })),
      (e) => live && setErr(errorText(e)),
    )
    return () => {
      live = false
    }
  }, [iScope])
  // Session templates: the whole list for a scope is saved at once.
  const [tLoaded, setTLoaded] = useState<Partial<Record<Scope, Template[]>>>({})
  const [tDrafts, setTDrafts] = useState<Partial<Record<Scope, Template[]>>>({})
  useEffect(() => {
    if (iScope in tLoaded) return
    let live = true
    window.leight.templates.get(iScope).then(
      (l) => live && setTLoaded((x) => ({ ...x, [iScope]: l })),
      (e) => live && setErr(errorText(e)),
    )
    return () => {
      live = false
    }
  }, [iScope])
  const tList = tDrafts[iScope] ?? tLoaded[iScope] ?? []
  const editT = (l: Template[]) => setTDrafts((d) => ({ ...d, [iScope]: l }))
  const aText = aDrafts[iScope] ?? aLoaded[iScope] ?? ''
  const iText = iDrafts[iScope] ?? iLoaded[iScope] ?? ''
  const tooLong = Object.values(iDrafts).some((t) => t.length > INSTR_MAX)
  const key = `${kind}:${scope}`
  useEffect(() => {
    if (key in loaded) return
    let live = true
    window.leight.git.getFormat(kind, scope).then(
      (t) => live && setLoaded((l) => ({ ...l, [key]: t })),
      (e) => live && setErr(errorText(e)),
    )
    return () => {
      live = false
    }
  }, [key])
  const text = drafts[key] ?? loaded[key] ?? ''
  const save = async () => {
    setSaving(true)
    setErr(null)
    try {
      const next = { ...s.settings, duelModel: duel.trim(), reviewModel: review.trim(), polish }
      await window.leight.settings.set(next)
      set({ settings: next })
      for (const [k, t] of Object.entries(drafts)) {
        if (t === loaded[k]) continue
        const [kk, sc] = k.split(':') as [Kind, Scope]
        await window.leight.git.saveFormat(kk, sc, t)
        setLoaded((l) => ({ ...l, [k]: t }))
      }
      setDrafts(() => ({}))
      for (const [sc, t] of Object.entries(iDrafts) as Array<[Scope, string]>) {
        if (t === iLoaded[sc]) continue
        await window.leight.instructions.set(sc, t)
        setILoaded((l) => ({ ...l, [sc]: t }))
        const cur = get().instructions
        if (cur) set({ instructions: { ...cur, [sc]: t } })
      }
      setIDrafts(() => ({}))
      for (const [sc, t] of Object.entries(aDrafts) as Array<[Scope, string]>) {
        if (t === aLoaded[sc]) continue
        await window.leight.skills.setAlways(sc, t.split(/[\s,]+/).filter(Boolean))
        setALoaded((l) => ({ ...l, [sc]: t }))
      }
      setADrafts({})
      for (const [sc, l] of Object.entries(tDrafts) as Array<[Scope, Template[]]>) {
        await window.leight.templates.set(sc, l)
        setTLoaded((x) => ({ ...x, [sc]: l }))
      }
      setTDrafts({})
      void refreshFormatSource()
      notify('Saved')
    } catch (e) {
      setErr(errorText(e))
    }
    setSaving(false)
  }
  const modelHelp = 'Pick a model, or Custom for a full model id'
  return (
    <main class="pane grow">
      <div class="scroll">
        <div class="settings-page">
          <h1>Settings</h1>
          <p class="muted">Set these once. Sessions use them until you change them.</p>
          {err && <Banner area="app" text={err} onDismiss={() => setErr(null)} />}
          <div class="card setting">
            <div class="grow">
              <b>Theme</b>
              <div class="muted">
                Follow the system, or always use light or dark. Applies at once.
              </div>
            </div>
            <Toggle
              label="Theme"
              value={s.settings.theme}
              options={[
                ['system', 'System'],
                ['light', 'Light'],
                ['dark', 'Dark'],
              ]}
              onChange={(theme) => {
                const next = { ...s.settings, theme }
                window.leight.settings.set(next).then(
                  () => set({ settings: next }),
                  (e) => setErr(errorText(e)),
                )
              }}
            />
          </div>
          <div class="card setting">
            <div class="grow">
              <b>Notifications</b>
              <div class="muted">
                A desktop notification when a session finishes or needs you, while Leight is not the
                focused window.
              </div>
            </div>
            <Toggle
              label="Notifications"
              value={s.settings.notify ? 'on' : 'off'}
              options={[
                ['on', 'On'],
                ['off', 'Off'],
              ]}
              onChange={(v) => {
                const next = { ...s.settings, notify: v === 'on' }
                window.leight.settings.set(next).then(
                  () => set({ settings: next }),
                  (e) => setErr(errorText(e)),
                )
              }}
            />
          </div>
          <div class="card setting">
            <div class="grow">
              <b>Duel opponent</b>
              <div class="muted">Model for the second Claude when you tick Agent duel</div>
            </div>
            <ModelSelect label="Duel opponent model" value={duel} onChange={setDuel} />
            <small class="muted help">{modelHelp}</small>
          </div>
          <div class="card setting">
            <div class="grow">
              <b>Second opinion</b>
              <div class="muted">Who reviews, in a fresh read-only session</div>
            </div>
            <ModelSelect label="Second opinion model" value={review} onChange={setReview} />
            <small class="muted help">{modelHelp}. Runs in a separate read-only session.</small>
          </div>
          <div class="card setting">
            <div class="grow">
              <b>Polish commit and PR text</b>
              <div class="muted">
                Rewrites generated text with a humanizer skill when one is installed (for example
                /humanizer:humanizer), so it reads like a person wrote it. Costs one more short run.
                Lines saying the text was generated by Claude are always removed.
              </div>
            </div>
            <Toggle
              label="Polish generated text"
              value={polish}
              options={[
                ['auto', 'Automatic'],
                ['off', 'Off'],
              ]}
              onChange={setPolish}
            />
          </div>
          <div class="card setting">
            <div class="grow">
              <b>Always include in prompts</b>
              <div class="muted">
                Added to the end of every session's first prompt and to its instructions to Claude,
                so you do not have to repeat it. Kept in Leight's config folder, never in the
                repository.
              </div>
            </div>
            <Toggle
              label="Instructions for"
              value={iScope}
              onChange={setIScope}
              options={[
                ['global', 'Global'],
                ['project', 'This project', !s.project],
              ]}
            />
            <textarea
              class="field mono fmt instr"
              rows={8}
              aria-label={`Always include in prompts, ${iScope}`}
              value={iText}
              disabled={!(iScope in iLoaded)}
              onInput={(e) => setIDrafts((d) => ({ ...d, [iScope]: e.currentTarget.value }))}
            />
            <small
              class={
                iText.length > INSTR_MAX
                  ? 'bad'
                  : iText.length > INSTR_MAX * 0.9
                    ? 'charcount near'
                    : 'muted'
              }
              aria-live="polite"
            >
              {iText.length} / {INSTR_MAX}
            </small>
            <small class="muted help">
              Yours and this project's text are both sent, yours first. Takes effect for new
              sessions. Empty text removes it.
            </small>
          </div>
          <div class="card setting">
            <div class="grow">
              <b>Always included skills</b>
              <div class="muted">
                Skill names (for example ponytail:ponytail), typed in front of the first prompt of
                every new session, before the ones you pick. Uses the same Global / This project
                choice as the text above.
              </div>
            </div>
            <input
              class="field mono"
              aria-label={`Always included skills, ${iScope}`}
              placeholder="ponytail:ponytail humanizer:humanizer"
              value={aText}
              disabled={!(iScope in aLoaded)}
              onInput={(e) => {
                const v = e.currentTarget.value
                setADrafts((d) => ({ ...d, [iScope]: v }))
              }}
            />
            <small class="muted help">
              Separate names with spaces. Takes effect for new sessions. Empty removes them.
            </small>
          </div>
          <div class="card setting">
            <div class="grow">
              <b>Session templates</b>
              <div class="muted">
                Prompts you can start a new session from, such as “Review PR {'{{number}}'}”. Put{' '}
                {'{{a name}}'} where you want to fill something in each time. Leight also offers a
                few built-in ones. Uses the same Global / This project choice as above.
              </div>
            </div>
            {tList.map((t, i) => (
              <div class="tpl" key={i}>
                <input
                  class="field"
                  aria-label={`Template ${i + 1} name`}
                  placeholder="Name"
                  maxLength={60}
                  value={t.name}
                  onInput={(e) => {
                    const name = e.currentTarget.value
                    editT(tList.map((x, j) => (j === i ? { ...x, name } : x)))
                  }}
                />
                <textarea
                  class="field mono fmt"
                  rows={3}
                  aria-label={`Template ${i + 1} prompt`}
                  maxLength={INSTR_MAX}
                  value={t.prompt}
                  onInput={(e) => {
                    const prompt = e.currentTarget.value
                    editT(tList.map((x, j) => (j === i ? { ...x, prompt } : x)))
                  }}
                />
                <button
                  type="button"
                  class="btn sm"
                  onClick={() => editT(tList.filter((_, j) => j !== i))}
                >
                  Remove
                </button>
              </div>
            ))}
            <div>
              <button
                type="button"
                class="btn sm"
                disabled={!(iScope in tLoaded)}
                onClick={() => editT([...tList, { name: '', prompt: '' }])}
              >
                Add template
              </button>
            </div>
            <small class="muted help">
              Both name and prompt are needed; saving shows an error otherwise. Removing every
              template deletes the list.
            </small>
          </div>
          <div class="card setting">
            <div class="grow">
              <b>Commit and PR format</b>
              <div class="muted">
                The project format overrides the global one. Use {'{branch}'} for the branch name.
                {scope === 'project' &&
                  " “This project” is stored in Leight's own config folder, not in the repository. Nothing is written into the repo."}
              </div>
            </div>
            <Toggle
              label="Format for"
              value={kind}
              onChange={setKind}
              options={[
                ['commit', 'Commit'],
                ['pr', 'Pull request'],
              ]}
            />
            <Toggle
              label="Scope"
              value={scope}
              onChange={setScope}
              options={[
                ['global', 'Global'],
                ['project', 'This project', !s.project],
              ]}
            />
            <textarea
              class="field mono fmt"
              aria-label={`${kind === 'pr' ? 'Pull request' : 'Commit'} format, ${scope}`}
              value={text}
              disabled={!(key in loaded)}
              onInput={(e) => setDrafts((d) => ({ ...d, [key]: e.currentTarget.value }))}
            />
          </div>
          <div class="end">
            <button
              type="button"
              class="btn pri"
              disabled={saving || tooLong || !validModel(duel) || !validModel(review)}
              onClick={() => void save()}
            >
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </main>
  )
}
