import {
  askConfirm,
  errorText,
  fail,
  get,
  loadFiles,
  loadSaved,
  notify,
  refreshGit,
  secretsText,
  select,
  set,
  setError,
  type FormatSource,
  type ReviewState,
  type State,
  type View,
} from './store'
import { prLink } from '../../shared/prlink'
import { commentsPrompt, failingChecksPrompt } from '../../shared/pr'
import { setCollapsed, type PanelId } from './panels'
import {
  mergeFindings,
  reviewNotesText,
  suggestionText,
  type FindingItem,
  type Note,
} from './review'
import type { NeedsConfirm, ReviewResult, Session } from '../../shared/api'

const L = () => window.leight

export function go(view: View): void {
  set({ view })
}
export function openNewSession(prompt = ''): void {
  set({ view: 'agent', newSession: true, newPrompt: prompt })
}

// Load the saved skill defaults once per project and pre-select them (project list wins).
export async function loadSkillDefaults(): Promise<void> {
  try {
    const d = get().skillDefaults ?? (await L().skills.defaults())
    set({ skillDefaults: d, skillsChosen: get().skillsChosen ?? d.project ?? d.global })
  } catch (e) {
    fail('agent', e)
  }
}

export async function loadInstructions(): Promise<void> {
  if (get().instructions) return
  try {
    const [g, p] = await Promise.all([
      L().instructions.get('global'),
      L().instructions.get('project'),
    ])
    set({ instructions: { global: g, project: p } })
  } catch {
    /* the line just stays hidden */
  }
}

export async function saveSkillDefaults(scope: 'global' | 'project', reset = false): Promise<void> {
  const chosen = get().skillsChosen ?? []
  const names = reset ? null : chosen
  try {
    await L().skills.setDefaults(scope, names)
    const d = get().skillDefaults ?? { global: [], project: null }
    set({
      skillDefaults: scope === 'global' ? { ...d, global: chosen } : { ...d, project: names },
      ...(reset ? { skillsChosen: d.global } : {}),
    })
    notify(
      reset
        ? 'This project uses the global skills again'
        : scope === 'global'
          ? 'Saved as the default for all projects'
          : 'Saved as the default for this project',
    )
  } catch (e) {
    fail('agent', e)
  }
}

export async function startSession(prompt: string, duel: boolean): Promise<void> {
  try {
    const d = get().skillDefaults
    const skills = get().skillsChosen ?? d?.project ?? d?.global ?? []
    const created = await L().sessions.create({ prompt, duel, skills })
    const sessions = [...get().sessions]
    for (const s of created) if (!sessions.some((x) => x.id === s.id)) sessions.push(s)
    set({ sessions, newPrompt: '', skillsChosen: null })
    if (created[0]) select(created[0].id)
    setError('agent', null)
  } catch (e) {
    fail('agent', e)
  }
}

// Ends a duel for good after asking. Returns the error text, or null when done or declined.
export async function discardDuel(duelId: string): Promise<string | null> {
  const ok = await askConfirm({
    title: 'Discard both?',
    body: 'Both worktrees and everything the two agents wrote in them are deleted. Your own branch is not changed.',
    confirm: 'Discard both',
    danger: true,
  })
  if (!ok) return null
  try {
    await L().duel.discard(duelId)
    return null
  } catch (e) {
    return errorText(e)
  }
}

export async function closeSession(s: Session): Promise<void> {
  if (s.duelId) {
    // Closing one side of a duel means ending the duel.
    const e = await discardDuel(s.duelId)
    if (e) setError('agent', e)
    return
  }
  const ok = await askConfirm({
    title: `Close “${s.title}”?`,
    body: s.worktree
      ? `The agent stops. Its work stays in ${s.worktree} on branch ${s.branch}, so nothing is lost, and Leight does not remove it.`
      : 'The agent stops. Save the session first if you want to resume it later.',
    confirm: 'Close session',
    danger: true,
  })
  if (!ok) return
  try {
    await L().sessions.close(s.id)
  } catch (e) {
    fail('agent', e)
  }
}

export async function renameSession(id: string, title: string): Promise<void> {
  const t = title.trim()
  if (!t) return
  try {
    await L().sessions.rename(id, t)
    set({ sessions: get().sessions.map((s) => (s.id === id ? { ...s, title: t } : s)) })
  } catch (e) {
    fail('agent', e)
  }
}

export async function saveSession(id: string | null): Promise<void> {
  if (!id) return
  try {
    await L().sessions.save(id)
    await loadSaved()
    notify('Session saved')
  } catch (e) {
    fail('agent', e)
  }
}

export async function resumeSaved(savedId: string): Promise<void> {
  try {
    const s = await L().sessions.resume(savedId)
    set({
      sessions: get().sessions.some((x) => x.id === s.id) ? get().sessions : [...get().sessions, s],
    })
    select(s.id)
  } catch (e) {
    fail('agent', e)
  }
}

export async function deleteSaved(savedId: string, title: string): Promise<void> {
  const ok = await askConfirm({
    title: `Delete saved session “${title}”?`,
    body: 'The saved entry is removed. This does not change any files.',
    confirm: 'Delete',
    danger: true,
  })
  if (!ok) return
  try {
    await L().sessions.deleteSaved(savedId)
    await loadSaved()
  } catch (e) {
    fail('agent', e)
  }
}

export async function copyText(text: string, what = 'Copied'): Promise<void> {
  try {
    await L().app.copy(text)
    notify(what)
  } catch (e) {
    fail('app', e)
  }
}

async function confirmSecrets(r: NeedsConfirm, target: string): Promise<boolean> {
  return askConfirm({
    title: 'Possible secrets found',
    body: (
      <>
        <p>
          The diff may contain secrets. If you continue it is sent to {target}. Values are not shown
          here.
        </p>
        <ul class="plain">
          {secretsText(r.secrets).map((t) => (
            <li class="mono" key={t}>
              {t}
            </li>
          ))}
        </ul>
      </>
    ),
    confirm: 'Send anyway',
    danger: true,
  })
}

export async function runReview(sessionId: string): Promise<void> {
  const prev = get().reviews[sessionId]
  const items = prev?.items ?? []
  const put = (r: Partial<ReviewState>) => {
    const cur = get().reviews[sessionId]
    if (cur) set({ reviews: { ...get().reviews, [sessionId]: { ...cur, ...r } } })
  }
  set({
    reviews: {
      ...get().reviews,
      [sessionId]: { status: 'loading', items, shown: true },
    },
  })
  const previous = items.map((x) => x.f)
  try {
    let r: ReviewResult | NeedsConfirm = await L().review.run(sessionId, false, previous)
    if ('secrets' in r) {
      if (!(await confirmSecrets(r, 'Claude for the review'))) {
        // nothing was sent: go back to what was there before
        return items.length ? put({ status: 'done' }) : closeReview(sessionId)
      }
      r = await L().review.run(sessionId, true, previous)
    }
    if ('secrets' in r) throw new Error('Secrets were reported again after confirmation.')
    put(
      r.parsed
        ? { status: 'done', items: mergeFindings(items, r.findings), raw: undefined }
        : { status: 'done', items: items.map((x) => ({ ...x, fresh: false })), raw: r.raw },
    )
  } catch (e) {
    put({ status: 'error', error: e instanceof Error ? e.message : String(e) })
  }
}
export function closeReview(sessionId: string): void {
  const r = get().reviews[sessionId]
  if (r) set({ reviews: { ...get().reviews, [sessionId]: { ...r, shown: false } } })
}
function patchFinding(sessionId: string, id: number, p: Partial<FindingItem>): void {
  const r = get().reviews[sessionId]
  if (!r) return
  const items = r.items.map((x) => (x.id === id ? { ...x, ...p } : x))
  set({ reviews: { ...get().reviews, [sessionId]: { ...r, items } } })
}
export async function sendFinding(sessionId: string, item: FindingItem): Promise<void> {
  try {
    await L().sessions.sendText(sessionId, suggestionText(item.f))
    patchFinding(sessionId, item.id, { sentAt: Date.now() })
  } catch (e) {
    fail('agent', e)
  }
}
export async function sendReviewNotes(sessionId: string, notes: Note[]): Promise<boolean> {
  try {
    await L().sessions.sendText(sessionId, reviewNotesText(notes))
    return true
  } catch (e) {
    fail('agent', e)
    return false
  }
}
export const dismissFinding = (sessionId: string, id: number) =>
  patchFinding(sessionId, id, { dismissed: true })
export const restoreFinding = (sessionId: string, id: number) =>
  patchFinding(sessionId, id, { dismissed: false })

// ---- panels ----
export function togglePanel(id: PanelId): void {
  const v = !get().collapsed[id]
  set({ collapsed: { ...get().collapsed, [id]: v } })
  setCollapsed(id, v)
}

// ---- Git ----

const busy = async (kind: State['gitBusy'], fn: () => Promise<void>) => {
  if (get().gitBusy) return
  set({ gitBusy: kind })
  setError('git', null)
  try {
    await fn()
  } catch (e) {
    fail('git', e)
  } finally {
    set({ gitBusy: '' })
  }
}

export const refreshFormatSource = async (): Promise<void> => {
  try {
    const src: FormatSource = await L().git.formatSource('pr')
    set({ formatSource: src })
  } catch {
    /* the chip just keeps its last value */
  }
}

// Tick or untick every changed file at once.
export async function setAllStaged(staged: boolean): Promise<void> {
  const paths = (get().gitStatus?.files ?? []).filter((f) => f.staged !== staged).map((f) => f.path)
  if (!paths.length) return
  try {
    await L().git.setStaged(staged ? paths : [], staged ? [] : paths)
    await refreshGit()
  } catch (e) {
    fail('git', e)
  }
}

export async function setStaged(path: string, staged: boolean): Promise<void> {
  try {
    await L().git.setStaged(staged ? [path] : [], staged ? [] : [path])
    await refreshGit()
  } catch (e) {
    fail('git', e)
  }
}

export const stagedCount = (): number => get().gitStatus?.files.filter((f) => f.staged).length ?? 0

export async function commit(): Promise<void> {
  const msg = get().commitMessage.trim()
  if (!msg) return setError('git', 'Write a commit message first.')
  if (stagedCount() === 0) return setError('git', 'Tick at least one file to commit.')
  await busy('commit', async () => {
    await L().git.commit(msg)
    set({ commitMessage: '', gitInfo: 'Committed.' })
    await refreshGit()
  })
}

export const pull = () =>
  busy('pull', async () => {
    const out = await L().git.pull()
    set({ gitInfo: out.trim() || 'Pulled.' })
    await refreshGit()
  })

export const push = () =>
  busy('push', async () => {
    const out = await L().git.push()
    set({ gitInfo: out.trim() || 'Pushed.', prLink: prLink(out) })
    await refreshGit()
  })

export const refreshPr = () =>
  busy('prStatus', async () => {
    set({ pr: await L().pr.status(get().selectedId) })
  })

export const createPr = (text: string) =>
  busy('prCreate', async () => {
    if (!text.trim())
      throw new Error('Generate or write a description first. Its first line is the title.')
    const ok = await askConfirm({
      title: 'Open a pull request?',
      body: 'The current branch must already be pushed. The first line of the description is the title.',
      confirm: 'Open pull request',
    })
    if (!ok) return
    set({ pr: await L().pr.create(get().selectedId, text), prLink: null })
  })

// Typed into the session's terminal, not submitted: the person reads it and presses Enter.
export async function sendPrToSession(what: 'checks' | 'comments'): Promise<void> {
  const { pr, selectedId } = get()
  const text = pr && (what === 'checks' ? failingChecksPrompt(pr) : commentsPrompt(pr))
  if (!text) return
  if (!selectedId) return setError('git', 'Open a session first to send this to.')
  try {
    await L().sessions.sendText(selectedId, text)
    go('agent')
  } catch (e) {
    fail('git', e)
  }
}

// "Git: commit" from the palette: go to the message, never commit unseen.
export function commitFocus(): void {
  go('git')
  if (get().collapsed.commit) togglePanel('commit')
  setTimeout(
    () => document.querySelector<HTMLElement>('[aria-label="Commit message"]')?.focus(),
    50,
  )
}

export async function pushConfirmed(): Promise<void> {
  const g = get().gitStatus
  const branch = g?.branch ?? get().project?.branch ?? ''
  const n = g?.ahead ?? 0
  const ok = await askConfirm({
    title: n > 0 ? `Push ${n} commit${n === 1 ? '' : 's'} on ${branch}?` : `Push ${branch}?`,
    body: 'The branch is pushed to its remote. Nothing is forced.',
    confirm: 'Push',
  })
  if (!ok) return
  go('git')
  await push()
}

export const generate = (kind: 'commit' | 'pr') =>
  busy(kind === 'commit' ? 'genCommit' : 'genPr', async () => {
    const id = get().selectedId
    let r = await L().git.generate(kind, id, false)
    if ('secrets' in r) {
      if (!(await confirmSecrets(r, 'Claude'))) return
      r = await L().git.generate(kind, id, true)
    }
    if ('secrets' in r) throw new Error('Secrets were reported again after confirmation.')
    set(kind === 'commit' ? { commitMessage: r.text } : { prText: r.text })
    if (r.via) notify(`Polished with ${r.via}`)
    await refreshFormatSource()
  })

// ---- branches ----
// Switching changes the files under a running agent, so ask first when one works in this checkout.
async function afterBranchChange(): Promise<void> {
  const p = await L().project.current()
  if (p) set({ project: p })
  await Promise.all([refreshGit(), loadFiles()])
}

export async function changeBranch(name: string, create: boolean): Promise<string | null> {
  const s = get()
  const live = s.sessions.filter(
    (x) => x.root === s.project?.root && !x.worktree && x.state !== 'exited',
  )
  if (live.length) {
    const ok = await askConfirm({
      title: create ? `Create and switch to “${name}”?` : `Switch to “${name}”?`,
      body: `Claude is running in this checkout (${live.map((x) => x.title).join(', ')}). Its files change under it when the branch changes.`,
      confirm: 'Switch branch',
    })
    if (!ok) return null
  }
  try {
    await (create ? L().git.createBranch(name) : L().git.switchBranch(name))
    await afterBranchChange()
    return null
  } catch (e) {
    return errorText(e)
  }
}

export async function restartSession(id: string): Promise<void> {
  try {
    await L().sessions.restart(id)
  } catch (e) {
    fail('agent', e)
  }
}
