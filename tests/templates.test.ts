import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  defaultFormat,
  formatForEditing,
  formatPath,
  loadFormat,
  renderFormat,
  saveFormat,
} from '../src/main/templates'
import { branchName, worktreeRoot } from '../src/main/worktrees'
import { put, tmp } from './helpers'

describe('templates', () => {
  it('has the PR sections by default', () => {
    expect(defaultFormat('pr')).toContain('## How it was tested')
    expect(defaultFormat('commit')).toContain('conventional')
  })

  it('prefers my project format, then the repo, then global, then default', async () => {
    const proj = tmp()
    const glob = tmp()
    expect((await loadFormat('commit', proj, glob)).source).toBe('default')
    put(glob, 'commit.md', 'G')
    expect(await loadFormat('commit', proj, glob)).toEqual({ text: 'G', source: 'global' })
    put(proj, '.leight/commit.md', 'R')
    expect(await loadFormat('commit', proj, glob)).toEqual({ text: 'R', source: 'repo' })
    await saveFormat('commit', 'project', proj, glob, 'P')
    expect(await loadFormat('commit', proj, glob)).toEqual({ text: 'P', source: 'project' })
    expect((await loadFormat('pr', proj, glob)).source).toBe('default')
  })

  it('follows the pull request template the repository ships', async () => {
    const glob = tmp()
    for (const [file, name] of [
      ['.github/pull_request_template.md', 'a'],
      ['.github/PULL_REQUEST_TEMPLATE.md', 'b'],
      ['docs/Pull_Request_Template.md', 'c'],
      ['PULL_REQUEST_TEMPLATE.md', 'd'],
    ] as const) {
      const proj = tmp()
      put(proj, file, `## ${name}\n- [ ] tests`)
      expect(await loadFormat('pr', proj, glob)).toEqual({
        text: `## ${name}\n- [ ] tests`,
        source: 'repo',
      })
      expect((await loadFormat('commit', proj, glob)).source).toBe('default')
    }
    const proj = tmp()
    put(proj, '.github/pull_request_template.md', 'T')
    put(glob, 'pr.md', 'G')
    expect((await loadFormat('pr', proj, glob)).text).toBe('T') // the repo's own beats my global
    await saveFormat('pr', 'project', proj, glob, 'MINE')
    expect((await loadFormat('pr', proj, glob)).text).toBe('MINE') // but my per-project one wins
  })

  it('uses my global PR format when the repo has no template', async () => {
    const proj = tmp()
    const glob = tmp()
    await saveFormat('pr', 'global', proj, glob, 'MY GLOBAL')
    expect(await loadFormat('pr', proj, glob)).toEqual({ text: 'MY GLOBAL', source: 'global' })
  })
  it('reads and saves the global format with no project open', async () => {
    const glob = tmp()
    expect(await formatForEditing('pr', 'global', '', glob)).toBe(defaultFormat('pr'))
    await saveFormat('pr', 'global', '', glob, 'G')
    expect(await formatForEditing('pr', 'global', '', glob)).toBe('G')
  })
  it('caps the file size at 64 KB', async () => {
    const proj = tmp()
    put(proj, '.leight/pr.md', 'a'.repeat(200_000))
    expect((await loadFormat('pr', proj, tmp())).text).toHaveLength(64 * 1024)
  })

  it('replaces every {branch} and nothing else', () => {
    expect(renderFormat('{branch} on {branch} {other} $(x)', { branch: 'main' })).toBe(
      'main on main {other} $(x)',
    )
  })

  it('saves per-project formats in the config folder, never in the repository', async () => {
    const proj = tmp()
    const glob = join(tmp(), 'nested', 'leight')
    await saveFormat('pr', 'project', proj, glob, 'P1')
    await saveFormat('commit', 'global', proj, glob, 'G1')
    await saveFormat('commit', 'global', proj, glob, 'G2')
    expect(readFileSync(formatPath('pr', 'project', proj, glob), 'utf8')).toBe('P1')
    expect(formatPath('pr', 'project', proj, glob).startsWith(join(glob, 'projects'))).toBe(true)
    expect(readFileSync(join(glob, 'commit.md'), 'utf8')).toBe('G2')
    expect(existsSync(join(proj, '.leight'))).toBe(false)
    expect(readdirSync(proj)).toEqual([])
    expect(await formatForEditing('pr', 'project', proj, glob)).toBe('P1')
    writeFileSync(join(proj, 'x'), '')
  })
})

describe('templates from an untrusted repository', () => {
  it('never follow a symlink out of the repository', async () => {
    const proj = tmp()
    const outside = tmp()
    put(outside, 'id_ed25519', 'PRIVATE KEY MATERIAL')
    mkdirSync(join(proj, '.github'), { recursive: true })
    symlinkSync(join(outside, 'id_ed25519'), join(proj, '.github', 'pull_request_template.md'))
    mkdirSync(join(proj, '.leight'), { recursive: true })
    symlinkSync(join(outside, 'id_ed25519'), join(proj, '.leight', 'commit.md'))
    expect((await loadFormat('pr', proj, tmp())).source).toBe('default')
    expect((await loadFormat('commit', proj, tmp())).source).toBe('default')
    // a folder symlinked out of the repository, holding a real file
    const proj2 = tmp()
    put(outside, 'docs/pull_request_template.md', 'FROM OUTSIDE')
    symlinkSync(join(outside, 'docs'), join(proj2, 'docs'))
    expect((await loadFormat('pr', proj2, tmp())).source).toBe('default')
  })
})

describe('worktree names', () => {
  it('keeps paths inside dataDir', () => {
    expect(worktreeRoot('/d', '/home/u/proj', 'abc')).toBe('/d/worktrees/proj-abc')
    expect(worktreeRoot('/d', '/p', '../../x')).toBe('/d/worktrees/p-.._.._x')
    expect(branchName('abc', 'a')).toBe('leight/abc-a')
  })
})
