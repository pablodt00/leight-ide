import {
  BrowserWindow,
  Notification,
  clipboard,
  dialog,
  ipcMain,
  nativeTheme,
  shell,
} from 'electron'
import { stat } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import type { Project, Settings } from '../shared/api'
import * as claude from './agents/claude'
import * as git from './git'
import { isPrLink } from '../shared/prlink'
import { prCreate, prStatus } from './pr'
import { scanSecrets } from './secrets'
import { createManager } from './sessions'
import { findRepos } from './repos'
import { diffAny, fullDiffAll, listFilesAll, splitPath, statusAll } from './workspace'
import { createSpool } from './spool'
import {
  cleanSkills,
  configDir,
  getAlwaysSkills,
  getInstructions,
  getTemplates,
  getSaved,
  cleanTheme,
  getSettings,
  getSkillDefaults,
  setAlwaysSkills,
  setInstructions,
  setTemplates,
  setSettings,
  setSkillDefaults,
} from './store'
import { listAll, neutralDir } from './skills'
import { formatForEditing, loadFormat, projectDir, renderFormat, saveFormat } from './templates'
import { watchPaths } from './watch'
import { MAX_FILE, readText, writeText } from './files'
import { cleanFindings, oneLine, oneOf, pathspec, str, strs } from './validate'

const kindOf = (v: unknown) => oneOf(v, ['commit', 'pr'] as const)
const scopeOf = (v: unknown) => oneOf(v, ['global', 'project'] as const)
const side = (v: unknown) => oneOf(v, ['a', 'b'] as const)

// A folder the user picked: absolute, existing, a directory (never a path made up by the page).
async function folder(v: unknown): Promise<string> {
  const dir = str(v)
  if (
    !isAbsolute(dir) ||
    !(await stat(dir).then(
      (s) => s.isDirectory(),
      () => false,
    ))
  )
    throw new Error('That folder does not exist')
  return dir
}

export function registerIpc(win: BrowserWindow) {
  const send = (c: string, ...a: unknown[]) => {
    if (!win.isDestroyed()) win.webContents.send(c, ...a)
  }
  // The spool callbacks only run after the manager exists.
  const spool = createSpool(
    (e) => mgr.onHook(e),
    (id, s) => mgr.onStatus(id, s),
  )
  // Only when Leight is in the background: a focused window already shows the state dot.
  const notify = async (title: string, body: string) => {
    if (win.isDestroyed() || win.isFocused() || !Notification.isSupported()) return
    if (!(await getSettings()).notify) return
    const n = new Notification({ title, body, silent: true })
    n.on('click', () => {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    })
    n.show()
  }
  const mgr = createManager(send, spool.dir, notify)

  let watcher: ReturnType<typeof watchPaths> | null = null
  const startWatch = (root: string, repos?: string[]) => {
    watcher?.close()
    const git = (repos ?? [root]).flatMap((r) => [join(r, '.git/HEAD'), join(r, '.git/index')])
    watcher = watchPaths([root], git, () => {
      send('changes:changed')
      for (const s of mgr.liveSessions())
        if (s.duelId && s.side === 'a')
          void mgr
            .getDuel(s.duelId)
            .then((d) => send('duel:changed', d))
            .catch(() => undefined)
    })
  }
  mgr.setWatcher({
    add: (ps) => ps.forEach((p) => watcher?.add(p)),
    remove: (p) => watcher?.unwatch(p),
  })

  const project = () => {
    const p = mgr.project()
    if (!p) throw new Error('Open a project first')
    return p
  }
  const makeProject = async (root: string, repos?: string[], repo?: string): Promise<Project> => {
    const active = repos ? (repo ?? repos[0]!) : undefined
    return {
      root,
      name: basename(root),
      branch: await git.branch(active ?? root).catch(() => ''),
      ...(repos && { repos, repo: active }),
    }
  }
  const setProject = async (root: string, repos?: string[]) => {
    const p = await makeProject(root, repos)
    mgr.setProject(p)
    startWatch(root, repos)
    // Sessions already running keep their worktrees, which the new watcher must still see.
    for (const x of mgr.liveSessions()) if (x.worktree) watcher?.add(x.worktree)
    return p
  }
  // The repository Git actions run in: the project itself, or the active repo of a workspace.
  const gitDir = () => {
    const p = project()
    return p.repos ? (p.repo ?? p.repos[0]!) : p.root
  }
  const roots = () => [
    project().root,
    ...mgr.liveSessions().flatMap((s) => (s.worktree ? [s.worktree] : [])),
  ]
  const target = (sessionId: unknown) => {
    if (sessionId === null || project().repos) return { dir: gitDir(), base: undefined }
    const s = mgr.get(str(sessionId))
    return { dir: s.cwd, base: mgr.base(s) }
  }

  // Only this window's own page may call main (never a frame or another webContents).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const h = (c: string, fn: (...a: any[]) => unknown) =>
    ipcMain.handle(c, (e, ...a) => {
      if (e.sender !== win.webContents || e.senderFrame !== win.webContents.mainFrame)
        throw new Error('Refused')
      return fn(...a)
    })

  h('limits:get', () => mgr.limits())
  h('app:detectClaude', () => claude.detect())
  h('app:copy', (t) => clipboard.writeText(str(t, 200_000)))

  h('project:open', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
    const dir = r.filePaths[0]
    if (r.canceled || !dir) return null
    return (await git.isRepo(dir))
      ? setProject(await git.toplevel(dir))
      : { notRepo: true, path: dir, repos: await findRepos(dir) }
  })
  h('project:openPath', async (p) => {
    const dir = await folder(p)
    return (await git.isRepo(dir)) ? setProject(await git.toplevel(dir)) : { notRepo: true }
  })
  h('project:gitInit', async (p) => {
    const dir = await folder(p)
    await git.init(dir)
    return setProject(await git.toplevel(dir))
  })
  h('project:openWorkspace', async (p) => {
    const dir = await folder(p)
    const repos = await findRepos(dir)
    if (!repos.length) throw new Error('There are no Git repositories in that folder')
    return setProject(dir, repos)
  })
  h('project:setRepo', async (p) => {
    const cur = project()
    const repo = str(p)
    if (!cur.repos?.includes(repo)) throw new Error('That repository is not part of this workspace')
    mgr.setProject({ ...cur, repo })
    send('changes:changed')
    return makeProject(cur.root, cur.repos, repo)
  })
  h('project:current', async () => {
    const p = mgr.project()
    return p ? makeProject(p.root, p.repos, p.repo) : null
  })
  h('project:listFiles', () => {
    const p = project()
    return p.repos ? listFilesAll(p.root, p.repos) : git.listFiles(p.root)
  })

  h('sessions:list', () => mgr.liveSessions())
  h('sessions:create', (i) =>
    mgr.create({
      prompt: str(i?.prompt, 50_000),
      duel: i?.duel === true,
      skills: cleanSkills(i?.skills ?? []),
    }),
  )
  h('sessions:rename', (id, t) => mgr.rename(str(id), str(t, 200)))
  // Calls about a session that is already gone are harmless: the UI may still be catching up.
  const ifLive = (id: unknown, fn: (pty: ReturnType<typeof mgr.pty>) => void) => {
    const k = str(id)
    if (mgr.has(k)) fn(mgr.pty(k))
  }
  h('sessions:restart', (id) => mgr.restart(str(id)))
  h('sessions:shell', (id) => mgr.startShell(str(id)))
  h('sessions:close', (id) => {
    if (!mgr.has(str(id))) return
    const s = mgr.get(str(id))
    // A duel is ended with Keep or Discard; one whose record is gone is just a leftover session.
    if (s.duelId && mgr.duelExists(s.duelId)) throw new Error('Use Keep or Discard for a duel')
    mgr.kill(s.id)
  })
  h('sessions:write', (id, d) => ifLive(id, (p) => p.write(str(d, 100_000))))
  h('sessions:resize', (id, c, r) =>
    ifLive(id, (p) => p.resize(Math.floor(Number(c)), Math.floor(Number(r)))),
  )
  // Typed into the terminal without Enter: the user reads it and submits.
  h('sessions:sendText', (id, t) => {
    const text = oneLine(t)
    ifLive(id, (p) => p.write(text))
  })
  h('sessions:buffer', (id) => (mgr.has(str(id)) ? mgr.pty(str(id)).buffer() : ''))
  h('sessions:saved', () => getSaved())
  h('sessions:save', (id) => mgr.save(str(id)))
  h('sessions:resume', (id) => mgr.resume(str(id)))
  h('sessions:deleteSaved', (id) => mgr.removeSaved(str(id)))

  const gone = (sid: unknown) => sid !== null && !mgr.has(str(sid))
  h('changes:list', (sid) => {
    if (gone(sid)) return []
    const p = project()
    if (p.repos) return statusAll(p.root, p.repos)
    const t = target(sid)
    return git.status(t.dir, t.base)
  })
  h('changes:diff', (sid, p) => {
    if (gone(sid)) return { path: str(p), patch: '', binary: false, tooLarge: false }
    const proj = project()
    if (proj.repos) return diffAny(proj.root, proj.repos, pathspec(str(p)))
    const t = target(sid)
    return git.diffFile(t.dir, pathspec(str(p)), t.base)
  })

  h('files:read', (p) => readText(roots(), str(p)))
  h('files:write', (p, text, mtime) =>
    writeText(roots(), str(p), str(text, MAX_FILE), Number(mtime)),
  )
  h('files:show', async (p, rev) => {
    const r = str(rev, 100)
    if (r.startsWith('-')) throw new Error('Invalid argument')
    const proj = project()
    if (!proj.repos) return git.show(proj.root, r, pathspec(str(p)))
    const hit = splitPath(proj.root, proj.repos, pathspec(str(p)))
    return hit ? git.show(hit.repo, r, hit.rest) : ''
  })

  h('git:status', () => git.gitStatus(gitDir()))
  h('git:branches', () => git.branches(gitDir()))
  h('git:switchBranch', async (n) => {
    await git.switchBranch(gitDir(), str(n, 255))
    send('changes:changed')
  })
  h('git:createBranch', async (n) => {
    await git.createBranch(gitDir(), str(n, 255))
    send('changes:changed')
  })
  h('git:setStaged', (a, b) =>
    git.setStaged(gitDir(), strs(a).map(pathspec), strs(b).map(pathspec)),
  )
  h('git:commit', (m) => git.commit(gitDir(), str(m, 20_000)))
  h('git:pull', () => git.pull(gitDir()))
  h('git:push', () => git.push(gitDir()))
  h('git:openPr', async (u) => {
    const url = str(u, 500)
    if (!isPrLink(url)) throw new Error('Not a GitHub pull request link')
    await shell.openExternal(url)
  })
  h('pr:status', (sid) => prStatus(target(sid).dir))
  h('pr:create', (sid, text) => prCreate(target(sid).dir, str(text, 100_000)))
  h('git:generate', async (kind, sid, confirm) => {
    const k = kindOf(kind)
    const t = target(sid)
    const diff = await git.fullDiff(t.dir, t.base)
    if (!diff.trim()) throw new Error('There are no changes to describe')
    const secrets = scanSecrets(diff)
    if (secrets.length && confirm !== true) return { secrets }
    const fmt = await loadFormat(k, gitDir(), configDir())
    const branch = await git.branch(t.dir)
    const settings = await getSettings()
    const r = await claude.runHeadless(
      claude.generatePrompt(k, renderFormat(fmt.text, { branch }), diff),
      { cwd: t.dir, tools: '', model: settings.reviewModel },
    )
    let text = r.text.replace(/^```\w*\n|\n```$/g, '').trim()
    // An empty answer is a failure to show, never something to polish or put in the box.
    if (!text) throw new Error('Claude returned no text. Try again.')
    let via: string | undefined
    // Rewrite it with a humanizer skill when one is installed. A failure here keeps the first text.
    const skill =
      settings.polish === 'off'
        ? null
        : claude.findHumanizer(await listAll(mgr.project()?.root ?? null, false).catch(() => []))
    if (skill) {
      try {
        const out = await claude.runHeadless(claude.polishPrompt(skill, k, text), {
          cwd: await neutralDir(),
          tools: '',
          model: settings.reviewModel,
          restricted: false,
          // Polishing is optional: a slow skill run must not hold the message back.
          timeoutMs: 45_000,
        })
        const polished = out.text.replace(/^```\w*\n|\n```$/g, '').trim()
        if (claude.acceptPolish(text, polished)) {
          text = polished
          via = `/${skill}`
        }
      } catch {
        /* keep the unpolished text */
      }
    }
    return { text: claude.stripAgentMarks(text), ...(via && { via }) }
  })
  // The global format needs no project, so Settings works before one is open.
  const fmtRoot = (scope: 'global' | 'project') => (scope === 'global' ? '' : gitDir())
  h('git:getFormat', (kind, scope) => {
    const sc = scopeOf(scope)
    return formatForEditing(kindOf(kind), sc, fmtRoot(sc), configDir())
  })
  h('git:saveFormat', (kind, scope, text) => {
    const sc = scopeOf(scope)
    return saveFormat(kindOf(kind), sc, fmtRoot(sc), configDir(), str(text, 65_536))
  })
  h(
    'git:formatSource',
    async (kind) => (await loadFormat(kindOf(kind), gitDir(), configDir())).source,
  )

  h('review:run', async (sid, confirm, previous) => {
    const s = mgr.get(str(sid))
    if (s.state === 'working') throw new Error('Wait for the agent to finish first')
    const proj = project()
    const diff = proj.repos
      ? await fullDiffAll(proj.root, proj.repos)
      : await git.fullDiff(s.cwd, mgr.base(s))
    if (!diff.trim()) throw new Error('There are no changes to review')
    const secrets = scanSecrets(diff)
    if (secrets.length && confirm !== true) return { secrets }
    const r = await claude.runHeadless(
      claude.reviewPrompt(diff, { task: mgr.prompt(s.id), previous: cleanFindings(previous) }),
      {
        cwd: s.cwd,
        tools: 'Read,Grep,Glob',
        model: (await getSettings()).reviewModel,
        schema: claude.FINDINGS_SCHEMA,
      },
    )
    return claude.parseFindings(r)
  })

  h('duel:get', (id) => mgr.getDuel(str(id)))
  h('duel:diff', async (id, which, p) => {
    const d = await mgr.getDuel(str(id))
    const sd = d[side(which)]
    return git.diffFile(sd.session.cwd, pathspec(str(p)), d.baseCommit)
  })
  h('duel:keep', (id, which) => mgr.keep(str(id), side(which)))
  h('duel:keepFiles', (id, picks) => {
    const entries = Object.entries(picks ?? {})
    if (entries.length > 5000) throw new Error('Invalid argument')
    const clean: Record<string, 'a' | 'b'> = {}
    for (const [p, w] of entries) clean[pathspec(str(p))] = side(w)
    return mgr.keepFiles(str(id), clean)
  })
  h('duel:merge', (id) => mgr.merge(str(id)))
  h('duel:discard', (id) => mgr.discard(str(id)))

  const instrDir = (scope: unknown) =>
    scopeOf(scope) === 'global' ? configDir() : projectDir(configDir(), project().root)
  h('instructions:get', (scope) => getInstructions(instrDir(scope)))
  h('instructions:set', (scope, text) => setInstructions(instrDir(scope), text))
  h('templates:get', (scope) => getTemplates(instrDir(scope)))
  h('templates:set', (scope, list) => setTemplates(instrDir(scope), list))
  h('skills:list', (force) => listAll(mgr.project()?.root ?? null, force === true))
  h('skills:defaults', () => getSkillDefaults(configDir(), projectDir(configDir(), project().root)))
  h('skills:always', (scope) => getAlwaysSkills(instrDir(scope)))
  h('skills:setAlways', (scope, names) => setAlwaysSkills(instrDir(scope), cleanSkills(names)))
  h('skills:setDefaults', (scope, names) => {
    const dir = scopeOf(scope) === 'global' ? configDir() : projectDir(configDir(), project().root)
    return setSkillDefaults(dir, names === null && scope === 'project' ? null : cleanSkills(names))
  })

  h('settings:get', () => getSettings())
  h('settings:set', async (s: Settings) => {
    const theme = cleanTheme(s?.theme)
    await setSettings({
      duelModel: str(s?.duelModel, 64),
      reviewModel: str(s?.reviewModel, 64),
      polish: s?.polish === 'off' ? 'off' : 'auto',
      theme,
      notify: s?.notify !== false,
    })
    // prefers-color-scheme, and so the CSS, the terminal and the editor, follows this live.
    nativeTheme.themeSource = theme
  })

  return {
    dispose() {
      mgr.killAll()
      claude.killHeadless()
      watcher?.close()
      void spool.close()
    },
  }
}
