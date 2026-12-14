import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as git from '../src/main/git'
import { g, mkRepo, put, tmp } from './helpers'

async function duel() {
  const repo = mkRepo()
  const base = await git.headCommit(repo)
  const data = tmp()
  const a = join(data, 'a')
  const b = join(data, 'b')
  await git.worktreeAdd(repo, a, 'leight/d-a', base)
  await git.worktreeAdd(repo, b, 'leight/d-b', base)
  await git.worktreeAdd(repo, a, 'leight/d-a', base) // idempotent
  return { repo, base, a, b }
}

describe('duel worktrees', () => {
  it('applies the winner cleanly (uncommitted) and removes both worktrees', async () => {
    const { repo, base, a, b } = await duel()
    put(a, 'a.txt', 'one\ntwo\nfrom a\n')
    put(a, 'added/new.txt', 'new\n')
    rmSync(join(a, 'b.txt'))
    put(b, 'a.txt', 'from b\n')

    expect(await git.applyWorktree(repo, a, base)).toEqual({ ok: true })
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('one\ntwo\nfrom a\n')
    expect(readFileSync(join(repo, 'added/new.txt'), 'utf8')).toBe('new\n')
    expect(existsSync(join(repo, 'b.txt'))).toBe(false)
    expect(await git.headCommit(repo)).toBe(base) // not committed

    await git.worktreeRemove(repo, a, 'leight/d-a')
    await git.worktreeRemove(repo, b, 'leight/d-b')
    await git.worktreeRemove(repo, b, 'leight/d-b') // idempotent
    expect(existsSync(a)).toBe(false)
    expect(g(repo, 'branch', '--list', 'leight/*').trim()).toBe('')
  })

  it('an empty change applies as ok', async () => {
    const { repo, base, a } = await duel()
    expect(await git.applyWorktree(repo, a, base)).toEqual({ ok: true })
  })

  it('refuses to delete branches Leight did not create', async () => {
    const { repo, a } = await duel()
    await expect(git.worktreeRemove(repo, a, 'main')).rejects.toThrow()
  })

  it('on conflict returns ok:false and loses nothing', async () => {
    const { repo, base, a } = await duel()
    put(a, 'a.txt', 'winner\n')
    put(a, 'extra.txt', 'extra\n')
    put(repo, 'a.txt', 'user edit\n') // uncommitted change to the same file
    const before = readFileSync(join(repo, 'a.txt'), 'utf8')
    const statusBefore = g(repo, 'status', '--porcelain')

    const r = await git.applyWorktree(repo, a, base)
    expect(r.ok).toBe(false)
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe(before)
    expect(existsSync(join(repo, 'extra.txt'))).toBe(false)
    expect(g(repo, 'status', '--porcelain')).toBe(statusBefore)
    expect(readFileSync(join(a, 'a.txt'), 'utf8')).toBe('winner\n')
    expect(readFileSync(join(a, 'extra.txt'), 'utf8')).toBe('extra\n')
  })

  it('on a context conflict after a new commit, apply check fails and repo is unchanged', async () => {
    const { repo, base, a } = await duel()
    put(a, 'a.txt', 'one\nTWO from winner\n')
    put(repo, 'a.txt', 'one\nTWO from user\n')
    g(repo, 'commit', '-qam', 'user commit')
    const head = g(repo, 'rev-parse', 'HEAD')
    const r = await git.applyWorktree(repo, a, base)
    expect(r.ok).toBe(false)
    expect(g(repo, 'rev-parse', 'HEAD')).toBe(head)
    expect(g(repo, 'status', '--porcelain')).toBe('')
    expect(readFileSync(join(a, 'a.txt'), 'utf8')).toBe('one\nTWO from winner\n')
  })
})
