import { useEffect, useRef, useState } from 'preact/hooks'
import { Logo } from '../icons'
import {
  loadInstructions,
  loadSkillDefaults,
  restartSession,
  runReview,
  saveSession,
  startSession,
} from '../actions'
import {
  cancelNotRepo,
  openFolder,
  openRepo,
  openWorkspace,
  runGitInit,
  selectedSession,
  set,
  shallow,
  useStore,
} from '../store'
import { modelLabel } from '../models'
import { Banner, Empty } from './common'
import { ChangesPanel } from './Changes'
import { PanelToggle } from './Splitter'
import { ReviewPanel } from './Review'
import { TerminalView } from './Terminal'
import { DuelView } from './Duel'
import { SkillPicker } from './SkillPicker'
import {
  BUILTIN_TEMPLATES,
  firstPlaceholder,
  hasPlaceholder,
  mergeTemplates,
  type Template,
} from '../templates'

export function NewSession() {
  const s = useStore(
    (x) => ({
      newPrompt: x.newPrompt,
      project: x.project,
      instructions: x.instructions,
      duelModel: x.settings.duelModel,
    }),
    shallow,
  )
  const [prompt, setPrompt] = useState(s.newPrompt)
  // a prompt set while this screen is already open (from the palette)
  useEffect(() => {
    if (s.newPrompt) setPrompt(s.newPrompt)
  }, [s.newPrompt])
  const [duel, setDuel] = useState(false)
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => ref.current?.focus(), [])
  useEffect(() => {
    void loadSkillDefaults()
    void loadInstructions()
  }, [])
  // Built-in templates, then yours, then this project's.
  const [templates, setTemplates] = useState<Template[]>(BUILTIN_TEMPLATES)
  useEffect(() => {
    let live = true
    const own = (sc: 'global' | 'project') =>
      sc === 'project' && !s.project ? [] : window.leight.templates.get(sc)
    Promise.all([own('global'), own('project')]).then(
      ([g, p]) => live && setTemplates(mergeTemplates(BUILTIN_TEMPLATES, g, p)),
      () => {}, // the built-in ones stay usable
    )
    return () => {
      live = false
    }
  }, [s.project?.root])
  const pick = (name: string) => {
    const t = templates.find((x) => x.name === name)
    if (!t) return
    setPrompt(t.prompt)
    const r = firstPlaceholder(t.prompt)
    // wait for the new text to be in the box, then select the first {{part}} to type over it
    setTimeout(() => {
      ref.current?.focus()
      if (r) ref.current?.setSelectionRange(r[0], r[1])
    })
  }
  const unfilled = hasPlaceholder(prompt)
  const start = async () => {
    if (!prompt.trim() || busy || unfilled) return
    setBusy(true)
    await startSession(prompt.trim(), duel && !s.project?.repos)
    setBusy(false)
  }
  const model = modelLabel(s.duelModel)
  return (
    <main class="pane grow">
      <Banner area="agent" />
      <div class="newsession">
        <h1>
          <Logo />
          New session
        </h1>
        <select
          class="field"
          aria-label="Start from a template"
          value=""
          onChange={(e) => pick(e.currentTarget.value)}
        >
          <option value="">Start from a template…</option>
          {templates.map((t) => (
            <option key={t.name} value={t.name}>
              {t.name}
            </option>
          ))}
        </select>
        <textarea
          ref={ref}
          class="field mono prompt"
          aria-label="First prompt"
          placeholder="What should Claude do?"
          value={prompt}
          onInput={(e) => setPrompt(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.ctrlKey) {
              e.preventDefault()
              void start()
            }
          }}
        />
        <SkillPicker />
        {(s.instructions?.global.trim() || s.instructions?.project.trim()) && (
          <p class="muted quiet-line">
            Your standing instructions are included.
            <button type="button" class="link" onClick={() => set({ view: 'settings' })}>
              Edit
            </button>
          </p>
        )}
        <div class="between">
          {s.project?.repos ? (
            <span class="muted">
              Claude works in the folder, across its {s.project.repos.length} repositories.
            </span>
          ) : (
            <label class="check">
              <input
                type="checkbox"
                checked={duel}
                onChange={(e) => setDuel(e.currentTarget.checked)}
              />
              <b>Agent duel</b>
              <span class="muted">against Claude ({model})</span>
            </label>
          )}
        </div>
        <div class="between">
          <span class="muted">
            {unfilled
              ? 'Replace the {{…}} parts of the template first.'
              : 'Title is taken from the prompt. You can rename it.'}
          </span>
          <button
            type="button"
            class="btn pri"
            disabled={!prompt.trim() || busy || unfilled}
            onClick={() => void start()}
          >
            {busy ? 'Starting…' : 'Start'} <kbd>Ctrl Enter</kbd>
          </button>
        </div>
      </div>
    </main>
  )
}

function NotRepo(props: { path: string; repos: string[]; canCancel: boolean }) {
  const { path, repos } = props
  const cancel = props.canCancel && (
    <button type="button" class="btn sm" onClick={cancelNotRepo}>
      Cancel
    </button>
  )
  return (
    <main class="pane grow">
      {repos.length > 0 ? (
        <Empty
          title={`This folder holds ${repos.length} Git ${repos.length === 1 ? 'repository' : 'repositories'}`}
          hint={path}
        >
          <button type="button" class="btn pri" onClick={() => void openWorkspace(path)}>
            Work in all {repos.length} repositories
          </button>
          <p class="muted">Or open just one:</p>
          <ul class="repo-list">
            {repos.map((r) => (
              <li key={r}>
                <button type="button" class="btn" onClick={() => void openRepo(r)}>
                  <span class="mono">{r.slice(path.length + 1)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div class="row-gap">
            <button type="button" class="btn sm" onClick={() => void openFolder()}>
              Open another folder
            </button>
            <button type="button" class="btn sm" onClick={() => void runGitInit()}>
              Make this folder a repository instead
            </button>
            {cancel}
          </div>
        </Empty>
      ) : (
        <Empty title="This folder is not a Git repository" hint={path}>
          <p>Leight needs Git to show changes and keep agents apart.</p>
          <div class="row-gap">
            <button type="button" class="btn pri" onClick={() => void runGitInit()}>
              Run git init
            </button>
            <button type="button" class="btn" onClick={() => void openFolder()}>
              Open another folder
            </button>
            {cancel}
          </div>
        </Empty>
      )}
    </main>
  )
}

export function AgentView() {
  // The session whose Terminal tab is showing; any other session shows Claude.
  const [shellFor, setShellFor] = useState<string | null>(null)
  const s = useStore(
    (x) => ({
      loading: x.loading,
      claude: x.claude,
      project: x.project,
      notRepo: x.notRepo,
      notRepoRepos: x.notRepoRepos,
      newSession: x.newSession,
      asideCollapsed: x.collapsed.aside,
      sel: selectedSession(x),
      review: x.selectedId && x.reviews[x.selectedId]?.shown ? x.reviews[x.selectedId] : undefined,
    }),
    shallow,
  )
  const { sel, review } = s
  if (s.loading) return <main class="pane grow" aria-busy="true" />
  if (s.claude && !s.claude.installed)
    return (
      <main class="pane grow">
        <Empty
          title="Claude Code is not installed"
          hint="Leight runs the claude command on your computer."
        >
          <ol class="steps">
            <li>
              Install Claude Code from its official page and make sure `claude` works in a terminal.
            </li>
            <li>Run `claude` once and sign in.</li>
            <li>Restart Leight.</li>
          </ol>
        </Empty>
      </main>
    )
  // Shown over the open project (kept meanwhile) until a repository is chosen or it is cancelled.
  if (s.notRepo !== null)
    return <NotRepo path={s.notRepo} repos={s.notRepoRepos} canCancel={!!s.project} />
  if (!s.project)
    return (
      <main class="pane grow">
        <Empty title="No project open" hint="Open a Git folder to start an agent session.">
          <button type="button" class="btn pri" onClick={() => void openFolder()}>
            Open folder
          </button>
        </Empty>
      </main>
    )
  if (s.newSession || !sel) return <NewSession />
  if (sel.duelId) return <DuelView key={sel.duelId} duelId={sel.duelId} />
  const exited = sel.state === 'exited'
  const tab = shellFor === sel.id ? 'shell' : 'claude'
  const openTab = async (t: 'claude' | 'shell') => {
    if (t === 'shell') await window.leight.sessions.shell(sel.id).catch(() => {})
    setShellFor(t === 'shell' ? sel.id : null)
  }
  return (
    <>
      <section class="pane grow term-pane">
        <div class="head">
          <b class="trunc">{sel.title}</b>
          <div class="seg small" role="group" aria-label="Session tabs">
            {(['claude', 'shell'] as const).map((t) => (
              <button
                type="button"
                key={t}
                class={tab === t ? 'tab on' : 'tab'}
                aria-pressed={tab === t}
                onClick={() => void openTab(t)}
              >
                {t === 'claude' ? 'Claude' : 'Terminal'}
              </button>
            ))}
          </div>
          {sel.worktree && <span class="muted mono trunc small">{sel.worktree}</span>}
          <span class="grow" />
          {s.asideCollapsed && (
            <PanelToggle id="aside" name="changes panel" side="right" keys="Ctrl Shift B" />
          )}
        </div>
        <Banner area="agent" />
        {exited && (
          <div class="banner info" role="status">
            <span class="banner-text">
              Claude is not running in this session (it was closed or stopped).
            </span>
            <button type="button" class="btn sm" onClick={() => void restartSession(sel.id)}>
              Restart Claude
            </button>
          </div>
        )}
        <TerminalView key={sel.id} sessionId={sel.id} hidden={tab === 'shell'} />
        {tab === 'shell' && <TerminalView key={sel.id + ':sh'} sessionId={sel.id + ':sh'} />}
      </section>
      {s.asideCollapsed ? null : review ? (
        <ReviewPanel key={sel.id} sessionId={sel.id} />
      ) : (
        <ChangesPanel
          key={sel.id}
          sessionId={sel.id}
          actions={
            <>
              <button
                type="button"
                class="btn sm"
                disabled={sel.state === 'working'}
                title={
                  sel.state === 'working'
                    ? 'Wait until Claude stops working'
                    : 'Ask Claude for a review of these changes'
                }
                onClick={() => void runReview(sel.id)}
              >
                Second opinion
              </button>
              <button type="button" class="btn sm pri" onClick={() => void saveSession(sel.id)}>
                Save session
              </button>
            </>
          }
        />
      )}
    </>
  )
}
