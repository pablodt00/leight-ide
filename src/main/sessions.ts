import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  AgentState,
  ChangedFile,
  Duel,
  DuelSide,
  Limits,
  Project,
  SavedSession,
  Session,
} from '../shared/api'
import * as claude from './agents/claude'
import * as git from './git'
import type { Pty } from './pty'
import {
  combinedAlwaysSkills,
  combinedInstructions,
  configDir,
  dataDir,
  getSaved,
  getSettings,
  putSaved,
  removeSaved,
} from './store'
import { projectDir } from './templates'
import { branchName, worktreeRoot } from './worktrees'

interface Live {
  s: Session
  prompt: string
  renamed: boolean // a user rename wins over Claude's own title
  pty: Pty
  shell?: Pty // the plain terminal tab, started on first use
  finishedAt: number | null
  hooked: boolean // a hook event has arrived, so state comes from Claude itself
  lastData: number // last terminal output, for sessions whose hooks never fire
  born: number
}
interface DuelRec {
  id: string
  prompt: string
  root: string
  baseCommit: string
  dirty: boolean
  skills: string[] // the skills the duel started with, repeated when the results are combined
}

export const SHELL_SUFFIX = ':sh'
const isShell = (id: string) => id.endsWith(SHELL_SUFFIX)
const baseId = (id: string) => id.slice(0, -SHELL_SUFFIX.length)

// Patch folders left by "combine" are only needed while that chat runs: drop the old ones.
export async function pruneMerges(root = join(dataDir(), 'merges'), days = 14): Promise<void> {
  const cutoff = Date.now() - days * 86_400_000
  for (const name of await readdir(root).catch(() => [])) {
    const dir = join(root, name)
    const m = (await stat(dir).catch(() => null))?.mtimeMs
    if (m !== undefined && m < cutoff) await rm(dir, { recursive: true, force: true })
  }
}

// Output in the last couple of seconds means the agent is busy.
export const inferState = (now: number, lastData: number): 'working' | 'idle' =>
  now - lastData < 2500 ? 'working' : 'idle'

// What to tell the user about a state change, or null. Only "finished" (working to idle) and
// "needs you" are worth interrupting for; starting up or exiting are not.
export function notifyText(
  prev: AgentState,
  s: { title: string; state: AgentState },
): { title: string; body: string } | null {
  if (s.state === 'waiting' && prev !== 'waiting')
    return { title: 'Claude needs you', body: s.title }
  if (s.state === 'idle' && prev === 'working') return { title: 'Claude finished', body: s.title }
  return null
}

export const titleFrom = (prompt: string) => {
  const line = prompt.split('\n').find((l) => l.trim()) ?? 'Session'
  const t = line.trim().replace(/\s+/g, ' ')
  return t.length > 48 ? t.slice(0, 47) + '…' : t
}

export function createManager(
  send: (channel: string, ...args: unknown[]) => void,
  spool: string,
  notify: (title: string, body: string) => void = () => undefined,
) {
  pruneMerges().catch(() => undefined)
  const live = new Map<string, Live>()
  const duels = new Map<string, DuelRec>()
  let project: Project | null = null
  let limits: Limits | null = null

  // If a policy or an old version keeps the hooks from firing, "working" would stay forever. After a
  // grace period such a session is judged by its terminal output instead: output means working,
  // quiet means idle. (Waiting cannot be seen this way.) The timer only runs while one exists.
  const GRACE = Number(process.env['LEIGHT_HOOK_GRACE_MS']) || 12_000
  let timer: NodeJS.Timeout | null = null
  function checkUnhooked() {
    const now = Date.now()
    let any = false
    for (const l of live.values()) {
      if (l.hooked || l.s.state === 'exited') continue
      any = true
      if (now - l.born < GRACE) continue
      const next = inferState(now, l.lastData)
      if (next === l.s.state) continue
      const prev = l.s.state
      l.s.state = next
      if (next === 'idle') l.finishedAt ??= now
      else l.finishedAt = null
      emit(l)
      alert(prev, l)
      if (l.s.duelId) notifyDuel(l.s.duelId)
    }
    if (!any && timer) {
      clearInterval(timer)
      timer = null
    }
  }
  function watchSignals() {
    if (timer) return
    timer = setInterval(checkUnhooked, 1500)
    timer.unref()
  }

  const emit = (l: Live) => send('sessions:state', l.s)
  const alert = (prev: AgentState, l: Live) => {
    const n = notifyText(prev, l.s)
    if (n) notify(n.title, n.body)
  }
  const need = () => {
    if (!project) throw new Error('Open a project first')
    return project
  }
  const get = (id: string) => {
    const l = live.get(id)
    if (!l) throw new Error('Unknown session')
    return l
  }

  async function startPty(l: Live, spec: claude.LaunchSpec): Promise<void> {
    const { Pty } = await import('./pty') // node-pty loads only when a session starts
    const s = l.s
    // Output reaches the window in batches of at most one every 8 ms instead of one message per chunk.
    let pending = ''
    let flush: NodeJS.Timeout | null = null
    const send8 = () => {
      flush = null
      if (!pending) return
      const out = pending
      pending = ''
      send('sessions:data', s.id, out)
    }
    const pty = new Pty(
      spec.file,
      spec.args,
      s.cwd,
      spec.env,
      (d) => {
        l.lastData = Date.now()
        pending += d
        flush ??= setTimeout(send8, 8)
      },
      () => {
        if (flush) clearTimeout(flush)
        send8()
        // A session that was closed is gone: its exit must not announce it again.
        if (live.get(s.id) !== l || l.pty !== pty) return
        s.state = 'exited'
        l.finishedAt ??= Date.now()
        emit(l)
        if (s.duelId) notifyDuel(s.duelId)
      },
    )
    l.pty = pty
    l.born = Date.now()
    watchSignals()
  }

  async function spawn(
    s: Session,
    spec: claude.LaunchSpec,
    prompt = '',
    renamed = false,
  ): Promise<void> {
    const l: Live = {
      s,
      prompt,
      renamed,
      finishedAt: null,
      hooked: false,
      lastData: 0,
      born: 0,
      pty: undefined as unknown as Pty,
    }
    await startPty(l, spec) // a failure leaves nothing half-registered
    live.set(s.id, l)
    emit(l)
  }

  // Standing instructions, read fresh for each start and resume.
  const instructionsFor = (root: string) =>
    combinedInstructions(configDir(), projectDir(configDir(), root))

  // Claude was closed by hand (or crashed): start it again in the same place, resuming the conversation.
  async function restart(id: string): Promise<void> {
    const l = get(id)
    if (l.s.state !== 'exited') throw new Error('Claude is still running in this session')
    await startPty(l, claude.resume({ id, spool, instructions: await instructionsFor(l.s.root) }))
    l.finishedAt = null
    l.s.state = 'idle'
    emit(l)
  }

  // A plain shell in the session's folder. Its terminal id is "<session id>:sh" (see SHELL_SUFFIX).
  async function startShell(id: string): Promise<void> {
    const l = get(id)
    if (l.shell) return
    const { Pty } = await import('./pty')
    const sid = id + SHELL_SUFFIX
    const shell = new Pty(
      process.env['SHELL'] || '/bin/bash',
      ['-i'],
      l.s.cwd,
      {},
      (d) => send('sessions:data', sid, d),
      () => {
        if (l.shell !== shell) return
        l.shell = undefined
        send('sessions:data', sid, '\r\n[shell ended. Close and reopen the tab for a new one]\r\n')
      },
    )
    l.shell = shell
  }

  const base = (s: Session) => (s.worktree ? s.baseCommit : undefined)

  async function newSession(
    o: Omit<Session, 'state' | 'context' | 'startedAt'>,
    prompt: string,
    skills: string[],
    model?: string,
  ) {
    const s: Session = { ...o, state: 'working', context: null, startedAt: Date.now() }
    const instructions = await instructionsFor(o.root)
    await spawn(
      s,
      claude.start({
        id: s.id,
        prompt: claude.withInstructions(claude.withSkills(prompt, skills), instructions),
        spool,
        model,
        instructions,
      }),
      prompt,
    )
    return s
  }

  async function worktreeFor(p: Project, id: string, suffix: string, commit: string) {
    const path = worktreeRoot(dataDir(), p.root, `${id}-${suffix}`)
    const branch = branchName(id, suffix)
    await git.worktreeAdd(p.root, path, branch, commit)
    return { path, branch }
  }

  async function create(input: {
    prompt: string
    duel: boolean
    skills: string[]
  }): Promise<Session[]> {
    const p = need()
    const prompt = input.prompt?.trim()
    if (typeof prompt !== 'string' || !prompt || prompt.length > 50_000)
      throw new Error('Write a prompt first')
    const ws = !!p.repos // a folder of repositories: one session sees all of them
    const commit = ws
      ? ''
      : await git.headCommit(p.root).catch(() => {
          throw new Error(
            'This repository has no commits yet. Make one first so Leight can track changes.',
          )
        })
    if (input.duel && ws)
      throw new Error(
        'Agent duel works in one repository at a time. Open a single repository to use it.',
      )
    const title = titleFrom(prompt)
    // the always-included skills come first, so the first of them runs as the command
    const skills = [
      ...new Set([
        ...(await combinedAlwaysSkills(configDir(), projectDir(configDir(), p.root))),
        ...input.skills,
      ]),
    ]
    const common = { title, agent: 'claude' as const, root: p.root, baseCommit: commit }

    if (input.duel) {
      const duelId = randomUUID()
      const dirty = await git.isDirty(p.root)
      duels.set(duelId, {
        id: duelId,
        prompt,
        root: p.root,
        baseCommit: commit,
        dirty,
        skills: skills,
      })
      const { duelModel } = await getSettings()
      const out: Session[] = []
      const made: { path: string; branch: string }[] = []
      try {
        for (const side of ['a', 'b'] as const) {
          const id = randomUUID()
          const w = await worktreeFor(p, duelId.slice(0, 8), side, commit)
          made.push(w)
          out.push(
            await newSession(
              { ...common, id, cwd: w.path, branch: w.branch, worktree: w.path, duelId, side },
              prompt,
              skills,
              side === 'b' ? duelModel : '',
            ),
          )
        }
      } catch (e) {
        // Half a duel is worse than none: stop what started and remove what was made.
        for (const s of out) kill(s.id)
        for (const w of made)
          await git.worktreeRemove(p.root, w.path, w.branch).catch(() => undefined)
        duels.delete(duelId)
        throw e
      }
      watcher?.add(out.map((s) => s.cwd))
      return out
    }

    // Two sessions in one checkout would overwrite each other: later ones get a worktree.
    const busy =
      !ws &&
      [...live.values()].some((l) => l.s.root === p.root && !l.s.worktree && l.s.state !== 'exited')
    const id = randomUUID()
    if (!busy) {
      return [
        await newSession(
          {
            ...common,
            id,
            cwd: p.root,
            branch: ws ? `${p.repos!.length} repositories` : await git.branch(p.root),
            worktree: null,
            duelId: null,
            side: null,
          },
          prompt,
          skills,
        ),
      ]
    }
    const w = await worktreeFor(p, id.slice(0, 8), 's', commit)
    const s = await newSession(
      { ...common, id, cwd: w.path, branch: w.branch, worktree: w.path, duelId: null, side: null },
      prompt,
      skills,
    )
    watcher?.add([w.path])
    return [s]
  }

  async function resume(savedId: string): Promise<Session> {
    need()
    const saved = (await getSaved()).find((x) => x.id === savedId)
    if (!saved) throw new Error('Saved session not found')
    if (live.has(saved.id)) throw new Error('This session is already running')
    const cwd = saved.worktree && existsSync(saved.worktree) ? saved.worktree : saved.root
    const s: Session = {
      id: saved.id,
      title: saved.title,
      agent: 'claude',
      root: saved.root,
      cwd,
      branch: saved.branch,
      worktree: cwd === saved.root ? null : cwd,
      // The commit the work was started from, not today's HEAD, or new commits show as reversed edits.
      baseCommit: saved.baseCommit || (await git.headCommit(saved.root).catch(() => '')),
      state: 'idle',
      context: null,
      startedAt: Date.now(),
      duelId: null,
      side: null,
    }
    const instructions = await instructionsFor(s.root)
    await spawn(s, claude.resume({ id: s.id, spool, instructions }), '', true)
    return s
  }

  async function save(id: string): Promise<SavedSession> {
    const { s } = get(id)
    const saved: SavedSession = {
      id: s.id,
      title: s.title,
      agent: 'claude',
      root: s.root,
      branch: s.branch,
      worktree: s.worktree,
      baseCommit: s.baseCommit,
      savedAt: Date.now(),
      resumeCommand: claude.resumeCommand(s.id),
    }
    await putSaved(saved)
    return saved
  }

  function kill(id: string) {
    const l = live.get(id)
    if (!l) return
    l.pty?.kill()
    const sh = l.shell
    l.shell = undefined // so its exit does not print a message for a session that is gone
    sh?.kill()
    live.delete(id)
    send('sessions:removed', id)
  }

  // ---- duel ----
  async function side(l: Live, b: string): Promise<DuelSide> {
    const files: ChangedFile[] = await git.status(l.s.cwd, b).catch(() => [])
    const sum = (k: 'added' | 'removed') => files.reduce((n, f) => n + (f[k] ?? 0), 0)
    return {
      session: l.s,
      files,
      added: sum('added'),
      removed: sum('removed'),
      seconds: l.finishedAt ? Math.round((l.finishedAt - l.s.startedAt) / 1000) : null,
    }
  }
  const members = (id: string) => ({
    a: [...live.values()].find((l) => l.s.duelId === id && l.s.side === 'a'),
    b: [...live.values()].find((l) => l.s.duelId === id && l.s.side === 'b'),
  })
  async function getDuel(id: string): Promise<Duel> {
    const d = duels.get(id)
    const { a, b } = members(id)
    if (!d || !a || !b) throw new Error('Unknown duel')
    return {
      id,
      prompt: d.prompt,
      baseCommit: d.baseCommit,
      dirty: d.dirty,
      a: await side(a, d.baseCommit),
      b: await side(b, d.baseCommit),
    }
  }
  function notifyDuel(id: string) {
    void getDuel(id)
      .then((d) => send('duel:changed', d))
      .catch(() => undefined)
  }

  // Discarding must finish even when something is half gone: stop both agents, try to remove both
  // worktrees, forget the duel, and only then report what could not be removed.
  async function removeDuel(id: string) {
    const d = duels.get(id)
    const m = members(id)
    const problems: string[] = []
    for (const l of [m.a, m.b]) {
      if (!l) continue
      const pty = l.pty
      kill(l.s.id)
      // An agent still writing would recreate files in a folder being deleted.
      await Promise.race([pty?.exited, new Promise((r) => setTimeout(r, 2000))])
      watcher?.remove(l.s.cwd)
      await git.worktreeRemove(d?.root ?? l.s.root, l.s.cwd, l.s.branch).catch((e: Error) => {
        problems.push(`${l.s.cwd}: ${e.message}`)
      })
    }
    duels.delete(id)
    if (problems.length) throw new Error(`Could not remove a worktree:\n${problems.join('\n')}`)
  }

  // Some files from one side, some from the other. Each file comes from exactly one side.
  async function keepFiles(id: string, picks: Record<string, 'a' | 'b'>) {
    const d = duels.get(id)
    const m = members(id)
    if (!d || !m.a || !m.b) throw new Error('Unknown duel')
    if (m.a.s.state === 'working' || m.b.s.state === 'working')
      throw new Error('Wait until both sides are done')
    const parts: { worktree: string; paths: string[] }[] = []
    for (const which of ['a', 'b'] as const) {
      const l = m[which]!
      const entries = new Map((await git.status(l.s.cwd, d.baseCommit)).map((f) => [f.path, f]))
      const chosen = Object.entries(picks)
        .filter(([, w]) => w === which)
        .map(([p]) => p)
      if (chosen.some((p) => !entries.has(p)))
        throw new Error('A chosen file was not changed on that side')
      // A renamed file is two changes (the new file and the removal of the old one): take both.
      const paths = chosen.flatMap((p) => {
        const old = entries.get(p)?.oldPath
        return old ? [p, old] : [p]
      })
      if (paths.length) parts.push({ worktree: l.s.cwd, paths })
    }
    if (!parts.length) throw new Error('Choose at least one file')
    const r = await git.applyMany(d.root, d.baseCommit, parts)
    if (!r.ok) return r
    await removeDuel(id)
    send('changes:changed')
    return { ok: true as const }
  }

  // Ends the duel and starts a normal session in the original folder with the whole task and both
  // results (saved as patches, because the worktrees go away with the duel).
  async function merge(id: string): Promise<Session> {
    const d = duels.get(id)
    const m = members(id)
    if (!d || !m.a || !m.b) throw new Error('Unknown duel')
    if (m.a.s.state === 'working' || m.b.s.state === 'working')
      throw new Error('Wait until both sides are done')
    if (
      [...live.values()].some((l) => l.s.root === d.root && !l.s.worktree && l.s.state !== 'exited')
    )
      throw new Error(
        'Another session is working in this folder. Close it first, so the new one has the folder to itself.',
      )
    const dir = join(dataDir(), 'merges', id.slice(0, 8))
    await mkdir(dir, { recursive: true, mode: 0o700 })
    const patches = { a: join(dir, 'agent-a.patch'), b: join(dir, 'agent-b.patch') }
    for (const side of ['a', 'b'] as const)
      await writeFile(patches[side], await git.patchOf(m[side]!.s.cwd, d.baseCommit))
    const prompt = claude.mergePrompt({
      task: d.prompt,
      base: d.baseCommit,
      a: patches.a,
      b: patches.b,
    })
    const s: Session = {
      id: randomUUID(),
      title: `Combine: ${titleFrom(d.prompt)}`,
      agent: 'claude',
      root: d.root,
      cwd: d.root,
      branch: await git.branch(d.root),
      worktree: null,
      baseCommit: d.baseCommit,
      state: 'working',
      context: null,
      startedAt: Date.now(),
      duelId: null,
      side: null,
    }
    const instructions = await instructionsFor(d.root)
    try {
      await spawn(
        s,
        claude.start({
          id: s.id,
          prompt: claude.withInstructions(claude.withSkills(prompt, d.skills), instructions),
          spool,
          addDirs: [dir],
          instructions,
        }),
        d.prompt,
      )
    } catch (e) {
      // Nothing was removed: the duel is still there, and the two results are on disk.
      throw new Error(`${(e as Error).message}\nBoth results are saved in ${dir}`, { cause: e })
    }
    // Only now does the duel end: its agents stop and its worktrees go. The patches stay.
    await removeDuel(id).catch(() => undefined)
    send('changes:changed')
    return s
  }

  async function keep(id: string, which: 'a' | 'b') {
    const d = duels.get(id)
    const l = members(id)[which]
    if (!d || !l) throw new Error('Unknown duel')
    if (l.s.state === 'working') throw new Error('Wait until this side is done')
    // Nothing is removed unless the winner applied cleanly.
    const r = await git.applyWorktree(d.root, l.s.cwd, d.baseCommit)
    if (!r.ok) return r
    await removeDuel(id)
    send('changes:changed')
    return { ok: true as const }
  }

  // ---- watcher glue (set by ipc) ----
  let watcher: { add(p: string[]): void; remove(p: string): void } | null = null

  // One create/keep/merge/discard at a time: a double click must not start two sessions in one
  // checkout, or combine the same duel twice.
  let chain: Promise<unknown> = Promise.resolve()
  const exclusive = <A extends unknown[], T>(fn: (...a: A) => Promise<T>) => {
    return (...a: A): Promise<T> => {
      const run = chain.then(
        () => fn(...a),
        () => fn(...a),
      )
      chain = run.catch(() => undefined)
      return run
    }
  }

  return {
    setWatcher: (w: typeof watcher) => (watcher = w),
    setProject: (p: Project | null) => (project = p),
    limits: () => limits,
    project: () => project,
    liveSessions: () => [...live.values()].map((l) => l.s),
    has: (id: string) => (isShell(id) ? !!live.get(baseId(id))?.shell : live.has(id)),
    startShell,
    duelExists: (id: string) => duels.has(id),
    restart,
    get: (id: string) => get(id).s,
    prompt: (id: string) => get(id).prompt,
    pty: (id: string) => (isShell(id) ? get(baseId(id)).shell! : get(id).pty),
    create: exclusive(create),
    resume,
    save,
    kill,
    getDuel,
    base,
    keep: exclusive(keep),
    keepFiles: exclusive(keepFiles),
    merge: exclusive(merge),
    discard: exclusive(removeDuel),
    removeSaved,
    onHook(e: Record<string, unknown>) {
      const l = live.get(String(e['session_id']))
      if (!l) return
      l.hooked = true
      const st = claude.stateFromHook(e)
      if (!st || l.s.state === 'exited') return
      const prev = l.s.state
      l.s.state = st
      if (st === 'idle') l.finishedAt ??= Date.now()
      else l.finishedAt = null
      emit(l)
      alert(prev, l)
      if (l.s.duelId) notifyDuel(l.s.duelId)
    },
    onStatus(id: string, status: Record<string, unknown>) {
      const l = live.get(id)
      if (!l) return
      // Limits belong to the account: any session's report updates them for all.
      const lim = claude.limitsFromStatus(status)
      if (lim && JSON.stringify(lim) !== JSON.stringify(limits)) {
        limits = lim
        send('limits:changed', lim)
      }
      const c = claude.contextFromStatus(status)
      const tok = claude.tokensFromStatus(status)
      const t = l.renamed ? null : claude.titleFromStatus(status)
      const sameTokens = tok?.used === l.s.tokens?.used && tok?.size === l.s.tokens?.size
      const cost = claude.costFromStatus(status)
      if (c === l.s.context && sameTokens && cost === (l.s.cost ?? null) && (!t || t === l.s.title))
        return
      l.s.cost = cost
      l.s.context = c
      l.s.tokens = tok
      if (t) l.s.title = t
      emit(l)
    },
    rename(id: string, title: string) {
      const l = get(id)
      l.s.title = title.trim().slice(0, 80) || l.s.title
      l.renamed = true
      emit(l)
    },
    killAll: () => [...live.keys()].forEach(kill),
  }
}
