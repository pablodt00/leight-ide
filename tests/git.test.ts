import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as git from '../src/main/git'
import { g, mkRepo, put, tmp } from './helpers'

describe('git status', () => {
  it('reports modified, staged, untracked, deleted and counts', async () => {
    const d = mkRepo()
    put(d, 'a.txt', 'one\ntwo\nthree\n')
    put(d, 'new.txt', 'x\ny\n')
    put(d, 'bin.dat', Buffer.from([0, 1, 2, 3]))
    rmSync(join(d, 'b.txt'))
    put(d, 'c.txt', 'c\n')
    g(d, 'add', 'c.txt')
    const files = await git.status(d)
    const by = Object.fromEntries(files.map((f) => [f.path, f]))
    expect(files.map((f) => f.path)).toEqual([...files.map((f) => f.path)].sort())
    expect(by['a.txt']).toMatchObject({
      status: 'M',
      staged: false,
      unstaged: true,
      added: 1,
      removed: 0,
    })
    expect(by['b.txt']).toMatchObject({ status: 'D', removed: 1 })
    expect(by['c.txt']).toMatchObject({ status: 'A', staged: true, added: 1 })
    expect(by['new.txt']).toMatchObject({ status: '?', added: 2, removed: 0 })
    expect(by['bin.dat']).toMatchObject({ status: '?', added: null, removed: null })
  })

  it('detects renames', async () => {
    const d = mkRepo()
    g(d, 'mv', 'b.txt', 'bb.txt')
    const [f] = await git.status(d)
    expect(f).toMatchObject({ path: 'bb.txt', oldPath: 'b.txt', status: 'R', staged: true })
  })

  it('works in a repo with no commits', async () => {
    const d = mkRepo(false)
    expect(await git.status(d)).toEqual([])
    put(d, 'a.txt', 'a\nb\n')
    put(d, 's.txt', 's\n')
    g(d, 'add', 's.txt')
    const files = await git.status(d)
    expect(files.find((f) => f.path === 's.txt')).toMatchObject({
      status: 'A',
      staged: true,
      added: 1,
    })
    expect(files.find((f) => f.path === 'a.txt')).toMatchObject({ status: '?', added: 2 })
    expect(await git.branch(d)).toBe('main')
    await expect(git.headCommit(d)).rejects.toThrow(/no commits/)
    await git.setStaged(d, [], ['s.txt'])
    expect((await git.status(d)).find((f) => f.path === 's.txt')?.status).toBe('?')
  })

  it('includes untracked files against a base commit', async () => {
    const d = mkRepo()
    const base = await git.headCommit(d)
    put(d, 'a.txt', 'changed\n')
    put(d, 'u.txt', '1\n2\n3\n')
    g(d, 'commit', '-qam', 'x')
    const files = await git.status(d, base)
    expect(files.map((f) => [f.path, f.status, f.added])).toEqual([
      ['a.txt', 'M', 1],
      ['u.txt', '?', 3],
    ])
  })

  it('gitStatus reports branch and upstream', async () => {
    const d = mkRepo()
    const s = await git.gitStatus(d)
    expect(s).toMatchObject({ branch: 'main', hasUpstream: false, ahead: 0, behind: 0 })
    g(d, 'checkout', '-q', '--detach')
    expect(await git.branch(d)).toMatch(/^\(detached [0-9a-f]+\)$/)
  })

  it('isRepo, toplevel, isDirty, listFiles', async () => {
    const d = mkRepo()
    expect(await git.isRepo(d)).toBe(true)
    expect(await git.isRepo(tmp())).toBe(false)
    expect(await git.isDirty(d)).toBe(false)
    put(d, '.gitignore', 'ign.txt\n')
    put(d, 'ign.txt', 'x')
    put(d, 'sub/n.txt', 'x')
    expect(await git.isDirty(d)).toBe(true)
    expect((await git.listFiles(d)).sort()).toEqual(['.gitignore', 'a.txt', 'b.txt', 'sub/n.txt'])
    expect((await git.toplevel(join(d, 'sub'))).endsWith(d.split('/').pop()!)).toBe(true)
  })
})

describe('git diffs', () => {
  it('diffs untracked, deleted and modified files', async () => {
    const d = mkRepo()
    put(d, 'new.txt', 'hello\n')
    rmSync(join(d, 'b.txt'))
    put(d, 'a.txt', 'one\n')
    expect((await git.diffFile(d, 'new.txt')).patch).toContain('+hello')
    expect((await git.diffFile(d, 'b.txt')).patch).toContain('-bee')
    expect((await git.diffFile(d, 'a.txt')).patch).toContain('-two')
    expect((await git.diffFile(d, 'nothing.txt')).patch).toBe('')
  })

  it('handles binary and large files', async () => {
    const d = mkRepo()
    put(d, 'bin.dat', Buffer.from([0, 1, 2]))
    expect(await git.diffFile(d, 'bin.dat')).toMatchObject({ binary: true, patch: '' })
    put(d, 'big.txt', 'x\n'.repeat(1_100_000)) // 2.2 MB
    expect(await git.diffFile(d, 'big.txt')).toMatchObject({ tooLarge: true, patch: '' })
    put(d, 'a.txt', 'y\n'.repeat(600_000)) // 1.2 MB tracked change, patch over 1 MB
    expect(await git.diffFile(d, 'a.txt')).toMatchObject({ tooLarge: true, patch: '' })
  })

  it('diffs a rename and works in a no-commit repo', async () => {
    const d = mkRepo()
    g(d, 'mv', 'b.txt', 'bb.txt')
    expect((await git.diffFile(d, 'bb.txt')).patch).toContain('rename to bb.txt')
    const e = mkRepo(false)
    put(e, 'f.txt', 'f\n')
    expect((await git.diffFile(e, 'f.txt')).patch).toContain('+f')
  })

  it('fullDiff includes untracked files and truncates with a marker', async () => {
    const d = mkRepo()
    put(d, 'a.txt', 'z\n')
    put(d, 'new.txt', 'brandnew\n')
    const all = await git.fullDiff(d)
    expect(all).toContain('+z')
    expect(all).toContain('+brandnew')
    const cut = await git.fullDiff(d, undefined, 50)
    expect(cut).toContain('diff truncated')
  })

  it('show returns content or empty string', async () => {
    const d = mkRepo()
    expect(await git.show(d, 'HEAD', 'a.txt')).toBe('one\ntwo\n')
    expect(await git.show(d, 'HEAD', 'missing.txt')).toBe('')
    await expect(git.show(d, '--help', 'a.txt')).rejects.toThrow()
  })
})

describe('stage, commit, pull, push', () => {
  it('round trips stage, unstage and commit', async () => {
    const d = mkRepo()
    put(d, 'a.txt', 'new\n')
    await expect(git.commit(d, 'msg')).rejects.toThrow(/Nothing is staged/)
    await git.setStaged(d, ['a.txt'], [])
    expect((await git.status(d))[0]).toMatchObject({ staged: true })
    await git.setStaged(d, [], ['a.txt'])
    expect((await git.status(d))[0]).toMatchObject({ staged: false })
    await git.setStaged(d, ['a.txt'], [])
    await expect(git.commit(d, '  ')).rejects.toThrow()
    await git.commit(d, 'feat: change\n\nbody line')
    expect(g(d, 'log', '-1', '--format=%B')).toContain('body line')
    expect(await git.isDirty(d)).toBe(false)
  })

  it('pushes with upstream setup and never forces', async () => {
    const bare = mkRepo(false, true)
    const a = mkRepo()
    g(a, 'remote', 'add', 'origin', bare)
    await git.push(a) // no upstream: push -u origin main
    expect((await git.gitStatus(a)).hasUpstream).toBe(true)

    // second clone pushes a commit
    const b = tmp()
    g(b, 'clone', '-q', bare, '.')
    g(b, 'config', 'user.name', 'T')
    g(b, 'config', 'user.email', 't@example.com')
    put(b, 'other.txt', 'o\n')
    g(b, 'add', '-A')
    g(b, 'commit', '-qm', 'other')
    await git.push(b)
    const remoteHead = g(bare, 'rev-parse', 'main').trim()

    // a diverges; a plain push must fail and leave the remote untouched
    put(a, 'mine.txt', 'm\n')
    g(a, 'add', '-A')
    g(a, 'commit', '-qm', 'mine')
    await expect(git.push(a)).rejects.toThrow()
    expect(g(bare, 'rev-parse', 'main').trim()).toBe(remoteHead)
    // and ff-only pull refuses to merge
    await expect(git.pull(a)).rejects.toThrow()
    // a fast-forward pull works on the other side
    expect(await git.pull(b)).toBeTypeOf('string')
  })

  it('has no force flag in source', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync(join(__dirname, '../src/main/git.ts'), 'utf8')
    const pushSrc = src.slice(
      src.indexOf('export async function push'),
      src.indexOf('export async function listFiles'),
    )
    expect(pushSrc).not.toMatch(/force|'-f'|\+refs/)
  })
})
