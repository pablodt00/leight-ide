import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Uses a fake `claude`; the real paid agent is never called.
const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8' })

function makeRepo() {
  const home = mkdtempSync(join(tmpdir(), 'leight-e2e-'))
  const repo = join(home, 'repo')
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  git(repo, 'config', 'user.email', 't@example.com')
  git(repo, 'config', 'user.name', 'Test')
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'init')
  return { home, repo }
}

async function launch(
  home: string,
  extra: Record<string, string> = {},
): Promise<{ app: ElectronApplication; win: Page }> {
  const app = await electron.launch({
    args: ['.'],
    chromiumSandbox: true, // Playwright adds --no-sandbox otherwise, which Leight refuses
    env: {
      ...process.env,
      LEIGHT_CLAUDE_BIN: resolve('tests/fixtures/fake-claude.mjs'),
      XDG_CONFIG_HOME: join(home, 'cfg'),
      XDG_DATA_HOME: join(home, 'data'),
      ...extra,
    },
  })
  return { app, win: await app.firstWindow() }
}

test('opens, exposes the API and recognises a repository', async () => {
  const { home, repo } = makeRepo()
  const { app, win } = await launch(home)
  await expect(win).toHaveTitle('Leight')
  await expect(win.getByText('No project open')).toBeVisible()
  const r = await win.evaluate(async (dir) => {
    const claude = await window.leight.app.detectClaude()
    const project = await window.leight.project.openPath(dir)
    const notRepo = await window.leight.project.openPath('/')
    return { claude, project, notRepo }
  }, repo)
  expect(r.claude.installed).toBe(true)
  expect('root' in r.project).toBe(true)
  expect(r.notRepo).toEqual({ notRepo: true })
  await app.close()
})

test('a session reports state, context and changes; a duel keeps one winner', async () => {
  const { home, repo } = makeRepo()
  const { app, win } = await launch(home)
  await win.evaluate((d) => window.leight.project.openPath(d), repo)

  // One session: hooks flip it to idle, the status line gives the context figure.
  const [s] = await win.evaluate(() =>
    window.leight.sessions.create({ prompt: 'do a thing', duel: false, skills: [] }),
  )
  expect(s!.cwd).toBe(repo)
  await expect
    .poll(async () => (await win.evaluate(() => window.leight.sessions.list()))[0]?.state)
    .toBe('idle')
  expect((await win.evaluate(() => window.leight.sessions.list()))[0]?.context).toBe(38)
  const changes = await win.evaluate((id) => window.leight.changes.list(id), s!.id)
  expect(changes.map((c) => c.path)).toContain('result.txt')

  // A second session on the same repo gets its own worktree.
  const [t] = await win.evaluate(() =>
    window.leight.sessions.create({ prompt: 'another', duel: false, skills: [] }),
  )
  expect(t!.worktree).not.toBeNull()
  expect(t!.worktree).not.toBe(repo)
  await win.evaluate((id) => window.leight.sessions.close(id), t!.id)
  await win.evaluate((id) => window.leight.sessions.close(id), s!.id)
  rmResult(repo)

  // A duel: two worktrees from one HEAD; keeping side A applies only A.
  const [a, b] = await win.evaluate(() =>
    window.leight.sessions.create({ prompt: 'duel', duel: true, skills: [] }),
  )
  expect(a!.worktree).not.toBe(b!.worktree)
  await expect
    .poll(async () => {
      const d = await win.evaluate((id) => window.leight.duel.get(id), a!.duelId!)
      return [d.a.session.state, d.b.session.state, d.a.files.length, d.b.files.length].join()
    })
    .toBe('idle,idle,2,2')
  const kept = await win.evaluate((id) => window.leight.duel.keep(id, 'a'), a!.duelId!)
  expect(kept).toEqual({ ok: true })
  expect(readFileSync(join(repo, 'result.txt'), 'utf8')).toBe(`written by ${a!.id}\n`)
  expect(existsSync(a!.worktree!)).toBe(false)
  expect(existsSync(b!.worktree!)).toBe(false)
  // Only the duel's branches go; a closed normal session keeps its worktree and branch.
  expect(git(repo, 'branch', '--list', 'leight/*-a', 'leight/*-b').trim()).toBe('')
  await win.screenshot({ path: 'test-results/after-duel.png' })
  await app.close()
})

function rmResult(repo: string) {
  execFileSync('rm', ['-f', join(repo, 'result.txt')])
}

test('the header menu creates and switches branches', async () => {
  const { home, repo } = makeRepo()
  const { app, win } = await launch(home)
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  await win.reload()
  await win.getByTitle('Switch branch').click()
  await win.getByLabel('Find or create a branch').fill('feature/menu')
  await win.getByRole('button', { name: /Create branch/ }).click()
  await expect(win.getByTitle('Switch branch')).toContainText('feature/menu')
  expect(git(repo, 'branch', '--show-current').trim()).toBe('feature/menu')

  await win.getByTitle('Switch branch').click()
  await win.screenshot({ path: 'test-results/branch-menu.png' })
  await win.getByRole('option', { name: /^main/ }).click()
  await expect(win.getByTitle('Switch branch')).toContainText('main')

  await win.getByTitle('Switch branch').click()
  await win.getByLabel('Find or create a branch').fill('bad name')
  await win.getByRole('button', { name: /Create branch/ }).click()
  await expect(win.getByRole('alert')).toContainText('not a valid branch name')
  await app.close()
})

test('the editor shows a diff for a modified file in a nested folder, and marks changed files', async () => {
  const { home, repo } = makeRepo()
  mkdirSync(join(repo, 'src/deep'), { recursive: true })
  writeFileSync(join(repo, 'src/deep/a.ts'), 'const a = 1\nconst b = 2\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'nested')
  writeFileSync(join(repo, 'src/deep/a.ts'), 'const a = 1\nconst b = 3\n')
  const { app, win } = await launch(home)
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  await win.reload()
  // the shortcut listener is attached once the app has loaded the project
  await expect(win.getByTitle('Switch branch')).toBeVisible()
  await win.keyboard.press('Control+2')
  // changed files are listed at the top of the tree and marked in it
  await expect(win.getByRole('heading', { name: /Changes \(1\)/ })).toBeVisible()
  await win.getByRole('button', { name: 'src/deep/a.ts' }).click()
  await expect(win.locator('.cm-content')).toContainText('const b = 3')
  await expect(win.locator('.cm-changedLine')).toHaveCount(1) // diff is on when opened from Changes
  await win.getByRole('button', { name: 'Hide diff' }).click()
  await expect(win.locator('.cm-changedLine')).toHaveCount(0)
  await win.getByRole('button', { name: 'Show diff' }).click()
  await expect(win.locator('.cm-changedLine')).toHaveCount(1)
  await expect(win.locator('.cm-deletedChunk')).toHaveCount(1)
  await app.close()
})

test('a panel resizes with the keyboard and collapses', async () => {
  const { home } = makeRepo()
  const { app, win } = await launch(home)
  const split = win.getByRole('separator', { name: 'Resize the sessions panel' })
  await split.focus()
  const before = Number(await split.getAttribute('aria-valuenow'))
  await win.keyboard.press('ArrowRight')
  expect(Number(await split.getAttribute('aria-valuenow'))).toBe(before + 16)
  await win.keyboard.press('Home')
  expect(await win.locator('.rail').evaluate((e) => e.getBoundingClientRect().width)).toBe(180)
  await win.keyboard.press('Control+Shift+E')
  await expect(win.locator('.rail.min')).toBeVisible()
  await win.keyboard.press('Control+Shift+E')
  await expect(win.locator('.rail.min')).toHaveCount(0)
  await app.close()
})

test('the skill picker adds skills in front of the prompt and saves defaults', async () => {
  const { home, repo } = makeRepo()
  const { app, win } = await launch(home)
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  await win.reload()
  await win.getByRole('button', { name: 'New session' }).click()

  await win.getByRole('button', { name: 'Add skill' }).click()
  await win.getByRole('option', { name: /ponytail/ }).click()
  await win.getByRole('option', { name: /humanizer/ }).click()
  await win.getByRole('button', { name: 'Done' }).click()
  await expect(win.getByRole('button', { name: 'Remove ponytail:ponytail' })).toBeVisible()
  await expect(win.getByRole('button', { name: 'Add skill' })).toBeFocused()

  await win.getByRole('button', { name: 'Save as default' }).click()
  await win.getByRole('menuitem', { name: 'For this project' }).click()

  await win.getByLabel('First prompt').fill('hello there')
  await win.getByLabel('First prompt').press('Control+Enter')
  await expect
    .poll(async () => (await win.evaluate(() => window.leight.sessions.list())).length)
    .toBe(1)
  const [s] = await win.evaluate(() => window.leight.sessions.list())
  await expect
    .poll(() => win.evaluate((id) => window.leight.sessions.buffer(id), s!.id))
    .toContain('/ponytail:ponytail hello there')
  expect(await win.evaluate((id) => window.leight.sessions.buffer(id), s!.id)).toContain(
    'Also use these skills: /humanizer:humanizer',
  )

  // After a reload the saved project list is pre-selected again.
  await win.reload()
  await win.getByRole('button', { name: 'New session' }).click()
  await expect(win.getByRole('button', { name: 'Remove humanizer:humanizer' })).toBeVisible()
  await expect(win.getByRole('button', { name: 'Remove ponytail:ponytail' })).toBeVisible()
  await app.close()
})

test('closing or exiting a session leaves no ghost, and an exited one can restart', async () => {
  const { home, repo } = makeRepo()
  const { app, win } = await launch(home)
  const errors: string[] = []
  app.process().stderr?.on('data', (d) => errors.push(String(d)))
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  const [s] = await win.evaluate(() =>
    window.leight.sessions.create({ prompt: 'hello', duel: false, skills: [] }),
  )
  await win.reload()
  await expect(win.locator('.rail .s')).toHaveCount(1)

  // The agent is closed by hand inside the terminal: the session stays, marked exited.
  await win.evaluate((id) => window.leight.sessions.write(id, '\x04'), s!.id)
  await expect(win.getByText('Claude is not running in this session')).toBeVisible()
  await win.getByRole('button', { name: 'Restart Claude' }).click()
  await expect
    .poll(async () => (await win.evaluate(() => window.leight.sessions.list()))[0]?.state)
    .not.toBe('exited')

  // Closing removes it for good: no ghost comes back when the process exit is reported.
  await win.locator('.rail .s').first().hover()
  await win.getByRole('button', { name: /^Close / }).click()
  await win.getByRole('dialog').getByRole('button', { name: 'Close session' }).click()
  await win.waitForTimeout(1200)
  await expect(win.locator('.rail .s')).toHaveCount(0)
  expect(await win.evaluate(() => window.leight.sessions.list())).toEqual([])
  // Late calls about a removed session are harmless.
  await win.evaluate((id) => window.leight.sessions.resize(id, 80, 24), s!.id)
  await win.evaluate((id) => window.leight.sessions.close(id), s!.id)
  expect(await win.evaluate((id) => window.leight.sessions.buffer(id), s!.id)).toBe('')
  expect(await win.evaluate((id) => window.leight.changes.list(id), s!.id)).toEqual([])
  expect(errors.join('').includes('Unknown session')).toBe(false)
  await app.close()
})

test('opening another folder shows a new session there, not the one still running', async () => {
  const { home, repo } = makeRepo()
  const other = join(home, 'other')
  execFileSync('git', ['init', '-q', '-b', 'main', other])
  git(
    other,
    '-c',
    'user.name=T',
    '-c',
    'user.email=t@example.com',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'init',
  )
  const { app, win } = await launch(home)
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  await win.evaluate(() =>
    window.leight.sessions.create({ prompt: 'first folder', duel: false, skills: [] }),
  )
  await win.reload()
  await expect(win.locator('.term-pane .head')).toContainText('first folder')

  // The folder picker is a native dialog: answer it with the other repository.
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, other)
  await win.getByTitle('Open another folder').click()
  await expect(win.locator('.proj-btn')).toContainText('other')
  await expect(win.getByRole('heading', { name: 'New session' })).toBeVisible()

  await win.getByLabel('First prompt').fill('second folder')
  await win.getByRole('button', { name: /^Start/ }).click()
  await expect(win.locator('.term-pane .head')).toContainText('second folder')
  const roots = await win.evaluate(() =>
    window.leight.sessions.list().then((l) => l.map((s) => s.root)),
  )
  expect(roots).toEqual([repo, other])
  await app.close()
})

test('the duel header shows its title and the rail has one row for the duel', async () => {
  const { home, repo } = makeRepo()
  const { app, win } = await launch(home)
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  await win.evaluate(() =>
    window.leight.sessions.create({ prompt: 'duel me', duel: true, skills: [] }),
  )
  await win.reload()
  await expect(win.locator('.duelhead').getByText('Agent duel')).toBeVisible()
  await expect(win.locator('.duelhead').getByText('duel me')).toBeVisible()
  await expect(win.locator('.rail .s')).toHaveCount(1)
  await expect(win.locator('.rail .s')).toContainText('Agent duel: A')
  await app.close()
})

test('a workspace of several repositories works together', async () => {
  const { home } = makeRepo()
  const ws = join(home, 'ws')
  for (const name of ['api', 'web']) {
    const r = join(ws, name)
    execFileSync('git', ['init', '-q', '-b', 'main', r])
    git(r, 'config', 'user.email', 't@example.com')
    git(r, 'config', 'user.name', 'Test')
    writeFileSync(join(r, 'a.txt'), 'one\n')
    git(r, 'add', '.')
    git(r, 'commit', '-qm', 'init')
  }
  const { app, win } = await launch(home)
  const p = await win.evaluate((d) => window.leight.project.openWorkspace(d), ws)
  expect(p.repos).toHaveLength(2)
  writeFileSync(join(ws, 'api', 'a.txt'), 'one\ntwo\n')
  writeFileSync(join(ws, 'web', 'new.txt'), 'hi\n')
  await win.reload()
  await expect(win.getByLabel('Repository')).toBeVisible()
  const files = await win.evaluate(() => window.leight.changes.list(null))
  expect(files.map((f) => f.path)).toEqual(['api/a.txt', 'web/new.txt'])
  expect((await win.evaluate(() => window.leight.changes.diff(null, 'api/a.txt'))).patch).toContain(
    '+two',
  )
  // Git acts on the repository chosen in the header, the agent works in the folder.
  expect((await win.evaluate(() => window.leight.git.status())).files.map((f) => f.path)).toEqual([
    'a.txt',
  ])
  await win.getByLabel('Repository').selectOption({ label: 'web' })
  await expect
    .poll(async () =>
      (await win.evaluate(() => window.leight.git.status())).files.map((f) => f.path),
    )
    .toEqual(['new.txt'])
  expect(await win.evaluate(() => window.leight.project.listFiles())).toContain('web/new.txt')
  const [s] = await win.evaluate(() =>
    window.leight.sessions.create({ prompt: 'both', duel: false, skills: [] }),
  )
  expect(s!.cwd).toBe(ws)
  expect(s!.worktree).toBeNull()
  await expect(
    win.evaluate(() => window.leight.sessions.create({ prompt: 'x', duel: true, skills: [] })),
  ).rejects.toThrow(/one repository/)
  await app.close()
})

test('closing a duel session from the rail discards the duel', async () => {
  const { home, repo } = makeRepo()
  const { app, win } = await launch(home)
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  const [a, b] = await win.evaluate(() =>
    window.leight.sessions.create({ prompt: 'duel', duel: true, skills: [] }),
  )
  await win.reload()
  await expect(win.locator('.rail .s')).toHaveCount(1)
  // The API still refuses a plain close of a duel side...
  await expect(win.evaluate((id) => window.leight.sessions.close(id), a!.id)).rejects.toThrow(
    /Keep or Discard/,
  )
  // ...but the close button in the rail now leads to the discard question.
  await win.locator('.rail .s').first().hover()
  await win.getByRole('button', { name: /^Close / }).click()
  await win.getByRole('dialog').getByRole('button', { name: 'Discard both' }).click()
  await expect(win.locator('.rail .s')).toHaveCount(0)
  expect(await win.evaluate(() => window.leight.sessions.list())).toEqual([])
  await duelRemoved(repo, a!.worktree!, b!.worktree!)
  await app.close()
})

async function duelDone(win: Page, duelId: string) {
  await expect
    .poll(async () => {
      const d = await win.evaluate((id) => window.leight.duel.get(id), duelId)
      return [d.a.session.state, d.b.session.state, d.a.files.length, d.b.files.length].join()
    })
    .toBe('idle,idle,2,2')
}

// The UI updates as soon as the agents stop; their worktrees and branches go after that.
async function duelRemoved(repo: string, ...worktrees: string[]) {
  await expect
    .poll(() =>
      [
        ...worktrees.filter((w) => existsSync(w)),
        git(repo, 'branch', '--list', 'leight/*').trim(),
      ].join(''),
    )
    .toBe('')
}

test('a duel combines chosen files from both sides', async () => {
  const { home, repo } = makeRepo()
  const { app, win } = await launch(home)
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  const [a, b] = await win.evaluate(() =>
    window.leight.sessions.create({ prompt: 'pick', duel: true, skills: [] }),
  )
  await duelDone(win, a!.duelId!)
  await win.reload()
  await expect(win.locator('.rail .s')).toHaveCount(1)
  await expect(win.locator('.rail .s')).toContainText('Agent duel')
  const sideA = win.locator('.duel-side').nth(0)
  const sideB = win.locator('.duel-side').nth(1)
  await sideA.locator('li', { hasText: 'result.txt' }).getByRole('checkbox').check()
  await sideB
    .locator('li', { hasText: `file-${b!.id.slice(0, 4)}.txt` })
    .getByRole('checkbox')
    .check()
  // taking result.txt from B moves it away from A
  await sideB.locator('li', { hasText: 'result.txt' }).getByRole('checkbox').check()
  await expect(
    sideA.locator('li', { hasText: 'result.txt' }).getByRole('checkbox'),
  ).not.toBeChecked()
  await sideA.locator('li', { hasText: 'result.txt' }).getByRole('checkbox').check()
  await expect(win.locator('.duelfoot')).toContainText('1 file from A, 1 from B')
  await win.getByRole('button', { name: 'Apply chosen files' }).click()
  await win.getByRole('dialog').getByRole('button', { name: 'Apply chosen files' }).click()
  await duelRemoved(repo, a!.worktree!, b!.worktree!)
  expect(readFileSync(join(repo, 'result.txt'), 'utf8')).toBe(`written by ${a!.id}\n`)
  expect(readFileSync(join(repo, `file-${b!.id.slice(0, 4)}.txt`), 'utf8')).toBe(`only ${b!.id}\n`)
  expect(existsSync(join(repo, `file-${a!.id.slice(0, 4)}.txt`))).toBe(false)
  await app.close()
})

test('Combine with Claude closes the duel and opens a normal chat with both results', async () => {
  const { home, repo } = makeRepo()
  const { app, win } = await launch(home)
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  const [a, b] = await win.evaluate(() =>
    window.leight.sessions.create({
      prompt: 'merge task text',
      duel: true,
      skills: ['ponytail:ponytail'],
    }),
  )
  await duelDone(win, a!.duelId!)
  await win.reload()
  await win.getByRole('button', { name: 'Combine with Claude' }).click()
  await win.getByRole('dialog').getByRole('button', { name: 'Combine' }).click()
  await expect
    .poll(async () => (await win.evaluate(() => window.leight.sessions.list())).length)
    .toBe(1)
  const [m] = await win.evaluate(() => window.leight.sessions.list())
  expect(m!.duelId).toBeNull()
  expect(m!.cwd).toBe(repo)
  expect(m!.worktree).toBeNull()
  await duelRemoved(repo, a!.worktree!, b!.worktree!)
  await expect
    .poll(() => win.evaluate((id) => window.leight.sessions.buffer(id), m!.id))
    .toContain('Two coding agents solved the same task')
  const buf = (await win.evaluate((id) => window.leight.sessions.buffer(id), m!.id)).replace(
    /\r?\n/g,
    '\n',
  )
  expect(buf).toContain('merge task text')
  expect(buf).toContain('--add-dir')
  expect(buf).toContain('prompt: /ponytail:ponytail')
  const dir = join(home, 'data', 'leight', 'merges', a!.duelId!.slice(0, 8))
  for (const [side, s] of [
    ['a', a!],
    ['b', b!],
  ] as const) {
    const f = join(dir, `agent-${side}.patch`)
    expect(buf).toContain(f)
    expect(readFileSync(f, 'utf8')).toContain(`file-${s.id.slice(0, 4)}.txt`)
  }
  await expect(win.getByText('The duel was closed.')).toBeVisible()
  await expect(win.getByRole('alert')).toHaveCount(0)
  await app.close()
})

test('standing instructions are sent with every session, yours first', async () => {
  const { home, repo } = makeRepo()
  const { app, win } = await launch(home)
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  await win.reload()
  await win.getByTitle('Settings').click()
  await win.getByLabel('Always include in prompts, project').fill('PROJECT-RULE')
  await win
    .getByRole('group', { name: 'Instructions for' })
    .getByRole('button', { name: 'Global' })
    .click()
  await win.getByLabel('Always include in prompts, global').fill('GLOBAL-RULE')
  await win.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(win.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible()
  expect(await win.evaluate(() => window.leight.instructions.get('project'))).toBe('PROJECT-RULE')
  await win.getByRole('button', { name: 'New session' }).click()
  await expect(win.getByText('Your standing instructions are included.')).toBeVisible()
  const [s] = await win.evaluate(() =>
    window.leight.sessions.create({ prompt: 'hi', duel: false, skills: [] }),
  )
  await expect
    .poll(() => win.evaluate((id) => window.leight.sessions.buffer(id), s!.id))
    .toMatch(/--append-system-prompt GLOBAL-RULE\s+PROJECT-RULE/)
  await app.close()
})

test('select all stages every file, and generated text is polished and cleaned', async () => {
  const { home, repo } = makeRepo()
  writeFileSync(join(repo, 'a.txt'), 'changed\n')
  writeFileSync(join(repo, 'b.txt'), 'changed too\n')
  writeFileSync(join(repo, 'c.txt'), 'new\n')
  const { app, win } = await launch(home)
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  await win.reload()
  // the shortcut listener is attached once the app has loaded the project
  await expect(win.getByTitle('Switch branch')).toBeVisible()
  await win.keyboard.press('Control+3')
  await expect(win.getByText('0 of 3 selected')).toBeVisible()
  await win.getByRole('button', { name: 'Select all' }).click()
  await expect(win.getByText('3 of 3 selected')).toBeVisible()
  expect((await win.evaluate(() => window.leight.git.status())).files.every((f) => f.staged)).toBe(
    true,
  )
  await win.getByRole('button', { name: 'Select none' }).click()
  await expect(win.getByText('0 of 3 selected')).toBeVisible()

  // The fake humanizer rewrites the text and leaves an attribution line, which Leight removes.
  const r = await win.evaluate(() => window.leight.git.generate('commit', null, false))
  expect('text' in r && r.via).toBe('/humanizer:humanizer')
  expect('text' in r && r.text.startsWith('polished:')).toBe(true)
  expect('text' in r && /Generated with/i.test(r.text)).toBe(false)

  const cfg = await win.evaluate(() => window.leight.settings.get())
  await win.evaluate((c) => window.leight.settings.set({ ...c, polish: 'off' }), cfg)
  const off = await win.evaluate(() => window.leight.git.generate('commit', null, false))
  expect('text' in off && off.via).toBeUndefined()
  expect('text' in off && off.text.startsWith('polished:')).toBe(false)
  await app.close()
})

test('the footer shows context, usage limits and what the agents are doing', async () => {
  const { home, repo } = makeRepo()
  const { app, win } = await launch(home)
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  await win.reload()
  const footer = win.locator('footer')
  await expect(footer).not.toContainText('Nothing to push') // silence when there is nothing to do
  await expect(footer).not.toContainText('files changed')
  await win.evaluate(() =>
    window.leight.sessions.create({ prompt: 'hello', duel: false, skills: [] }),
  )
  await win.reload() // the session is selected when the UI loads it
  await expect(footer.getByRole('meter', { name: 'Context used' })).toBeVisible()
  await expect(footer.getByRole('meter', { name: '5-hour usage limit used' })).toHaveAttribute(
    'aria-valuenow',
    '42',
  )
  await expect(footer).toContainText('week 85%') // shown once the weekly window is 70% or more
  await expect(footer.locator('[title*="380,000 of 1,000,000 tokens"]')).toBeVisible()
  expect(await win.evaluate(() => window.leight.limits.get())).toMatchObject({
    fiveHour: { used: 42 },
    sevenDay: { used: 85 },
  })
  await win.screenshot({ path: 'test-results/footer.png' })
  await app.close()
})

// What an organisation account or an older Claude Code may not provide must never break the app.
test('with no usage limits, no session name and a status line with little in it', async () => {
  const { home, repo } = makeRepo()
  const { app, win } = await launch(home, { FAKE_CLAUDE_PLAIN_STATUS: '1' })
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  await win.evaluate(() =>
    window.leight.sessions.create({ prompt: 'my first prompt', duel: false, skills: [] }),
  )
  await win.reload()
  const footer = win.locator('footer')
  await expect(footer.getByRole('meter', { name: 'Context used' })).toHaveAttribute(
    'aria-valuenow',
    '12',
  )
  await expect(footer.getByRole('meter', { name: '5-hour usage limit used' })).toHaveCount(0)
  expect(await win.evaluate(() => window.leight.limits.get())).toBeNull()
  // no generated title arrived, so the first prompt line stays
  await expect(win.locator('.rail .s').first()).toContainText('my first prompt')
  await app.close()
})

test('when hooks never fire, state follows the terminal output instead of staying "working"', async () => {
  const { home, repo } = makeRepo()
  const { app, win } = await launch(home, {
    FAKE_CLAUDE_NO_HOOKS: '1',
    LEIGHT_HOOK_GRACE_MS: '300',
  })
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  await win.evaluate(() => window.leight.sessions.create({ prompt: 'hi', duel: false, skills: [] }))
  await expect
    .poll(async () => (await win.evaluate(() => window.leight.sessions.list()))[0]?.state, {
      timeout: 15_000,
    })
    .toBe('idle')
  await app.close()
})

test('an old Claude Code gets a clear message instead of a failing command line', async () => {
  const { home, repo } = makeRepo()
  writeFileSync(join(repo, 'a.txt'), 'changed\n')
  const { app, win } = await launch(home, { FAKE_CLAUDE_VERSION: '2.0.5 (Claude Code)' })
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  expect((await win.evaluate(() => window.leight.app.detectClaude())).installed).toBe(true)
  await expect(
    win.evaluate(() => window.leight.git.generate('commit', null, false)),
  ).rejects.toThrow(/2\.1\.259 or newer \(you have 2\.0\.5\)/)
  await app.close()
})

test('Ctrl+B reaches the terminal and does not collapse the rail', async () => {
  const { home, repo } = makeRepo()
  const { app, win } = await launch(home)
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  await win.evaluate(() => window.leight.sessions.create({ prompt: 'hi', duel: false, skills: [] }))
  await win.reload()
  await win.locator('.xterm-helper-textarea').focus()
  await win.keyboard.press('Control+b')
  await win.waitForTimeout(300)
  await expect(win.locator('.rail')).not.toHaveClass(/min/)
  await win.keyboard.press('Control+Shift+E')
  await expect(win.locator('.rail.min')).toBeVisible() // the shortcut works from inside the terminal
  await app.close()
})
