import { _electron as electron, expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8' })

test('the Terminal tab runs a shell in the session folder and dies with the session', async () => {
  const home = mkdtempSync(join(tmpdir(), 'leight-e2e-'))
  const repo = join(home, 'repo')
  execFileSync('git', ['init', '-q', '-b', 'main', repo])
  git(repo, 'config', 'user.email', 't@example.com')
  git(repo, 'config', 'user.name', 'Test')
  writeFileSync(join(repo, 'a.txt'), 'one\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-qm', 'init')
  const app = await electron.launch({
    args: ['.'],
    chromiumSandbox: true,
    env: {
      ...process.env,
      LEIGHT_CLAUDE_BIN: resolve('tests/fixtures/fake-claude.mjs'),
      XDG_CONFIG_HOME: join(home, 'cfg'),
      XDG_DATA_HOME: join(home, 'data'),
    },
  })
  const win = await app.firstWindow()
  await win.evaluate((d) => window.leight.project.openPath(d), repo)
  const [s] = await win.evaluate(() =>
    window.leight.sessions.create({ prompt: 'hi', duel: false, skills: [] }),
  )
  await win.reload()
  await win.getByRole('button', { name: 'Terminal', exact: true }).click()
  const term = win.locator('.term-host:not([hidden]) .xterm-helper-textarea')
  await term.focus()
  await win.keyboard.type('pwd\n')
  await expect(win.locator('.term-host:not([hidden])')).toContainText(s!.cwd)
  // back to Claude and again: shell state survives
  await win.keyboard.type('FOO=kept\n')
  await win.getByRole('button', { name: 'Claude', exact: true }).click()
  await win.getByRole('button', { name: 'Terminal', exact: true }).click()
  await win.locator('.term-host:not([hidden]) .xterm-helper-textarea').focus()
  await win.keyboard.type('echo v=$FOO\n')
  await expect(win.locator('.term-host:not([hidden])')).toContainText('v=kept')
  // shell pid, then close session
  await win.keyboard.type('echo pid=$$\n')
  await win.waitForTimeout(500)
  const txt = await win.locator('.term-host:not([hidden])').innerText()
  const pid = /pid=(\d+)/.exec(txt.replace(/echo pid=\$\$/, ''))?.[1]
  expect(pid).toBeTruthy()
  await win.evaluate((id) => window.leight.sessions.close(id), s!.id)
  await expect
    .poll(() => {
      try {
        process.kill(Number(pid), 0)
        return 'alive'
      } catch {
        return 'dead'
      }
    })
    .toBe('dead')
  await app.close()
})
