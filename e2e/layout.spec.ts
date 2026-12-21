import { _electron as electron, expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

// Looks at the real layout in both themes: nothing clipped or overflowing, the 1px separators
// are drawn, and the editor follows a theme change without a reload. Uses the fake `claude`.
const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8' })

// Elements that cut their content off without an ellipsis, and the page itself scrolling sideways.
const clipped = () => {
  const bad: string[] = []
  const root = document.documentElement
  if (root.scrollWidth > root.clientWidth) bad.push('page scrolls sideways')
  for (const el of document.querySelectorAll<HTMLElement>(
    'header *, footer *, .head *, .tab, .btn',
  )) {
    const cs = getComputedStyle(el)
    if (cs.display === 'inline' || cs.display === 'none') continue
    if (cs.textOverflow === 'ellipsis' || /auto|scroll/.test(cs.overflowX)) continue
    if (el.scrollWidth > el.clientWidth + 1)
      bad.push(
        `${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? '').slice(0, 30)}"`,
      )
  }
  return bad
}

// Each chrome edge must have a visible border, not transparent and not the background colour.
const separators = () => {
  const edge = (sel: string, side: 'Top' | 'Right' | 'Bottom') => {
    const el = document.querySelector(sel)
    if (!el) return `${sel} missing`
    const cs = getComputedStyle(el)
    const w = parseFloat(cs.getPropertyValue(`border-${side.toLowerCase()}-width`))
    const c = cs.getPropertyValue(`border-${side.toLowerCase()}-color`)
    return w >= 1 && c !== 'rgba(0, 0, 0, 0)' && c !== cs.backgroundColor ? null : `${sel} ${side}`
  }
  return [edge('header', 'Bottom'), edge('footer', 'Top'), edge('.brand', 'Right')].filter(Boolean)
}

async function check(win: Page, theme: string, view: string) {
  expect(await win.evaluate(clipped), `clipped in ${theme} / ${view}`).toEqual([])
  expect(await win.evaluate(separators), `separators in ${theme} / ${view}`).toEqual([])
}

for (const theme of ['light', 'dark'] as const)
  test(`layout is clean in the ${theme} theme`, async () => {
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
    await win.setViewportSize({ width: 1100, height: 700 })
    await win.evaluate((d) => window.leight.project.openPath(d), repo)
    await win.evaluate(() =>
      window.leight.sessions.create({ prompt: 'hi', duel: false, skills: [] }),
    )
    await win.reload()
    await expect(win.getByTitle('Switch branch')).toBeVisible()
    // start in the other theme, then switch live: the editor must follow without a reload
    const other = theme === 'light' ? 'dark' : 'light'
    // emulateMedia flips prefers-color-scheme live, like the Settings theme does through nativeTheme
    await win.emulateMedia({ colorScheme: other })
    await win.keyboard.press('Control+2')
    await win.getByRole('button', { name: 'a.txt' }).click()
    await expect(win.locator('.cm-content')).toContainText('one')
    const bg = () => win.locator('.cm-editor').evaluate((e) => getComputedStyle(e).backgroundColor)
    const before = await bg()
    const cls = () => win.locator('.cm-editor').getAttribute('class')
    const clsBefore = await cls()
    await win.emulateMedia({ colorScheme: theme })
    await expect.poll(bg).not.toBe(before)
    // CodeMirror's own light/dark base class changes only if the editor was reconfigured
    await expect.poll(cls).not.toBe(clsBefore)
    // CodeMirror marks the editor dark through its own base class; it must match the theme
    await expect
      .poll(() => win.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches))
      .toBe(theme === 'dark')
    await check(win, theme, 'editor')
    for (const [key, view] of [
      ['Control+1', 'agent'],
      ['Control+3', 'git'],
    ] as const) {
      await win.keyboard.press(key)
      await check(win, theme, view)
    }
    await win.getByTitle('Settings').click()
    await check(win, theme, 'settings')
    await app.close()
  })
