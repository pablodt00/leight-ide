import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyMany, headCommit, worktreeAdd } from '../src/main/git'
import { g, mkRepo, put, tmp } from './helpers'

async function duel() {
  const repo = mkRepo()
  const base = await headCommit(repo)
  const a = join(tmp('leight-wa-'), 'a')
  const b = join(tmp('leight-wb-'), 'b')
  await worktreeAdd(repo, a, 'leight/t-a', base)
  await worktreeAdd(repo, b, 'leight/t-b', base)
  return { repo, base, a, b }
}

describe('applyMany', () => {
  it('takes some files from each side and applies them together', async () => {
    const { repo, base, a, b } = await duel()
    put(a, 'a.txt', 'from A\n')
    put(a, 'only-a.txt', 'A\n')
    put(b, 'a.txt', 'from B\n')
    put(b, 'b.txt', 'from B too\n')
    put(b, 'only-b.txt', 'B\n')
    const r = await applyMany(repo, base, [
      { worktree: a, paths: ['a.txt', 'only-a.txt'] },
      { worktree: b, paths: ['b.txt'] },
    ])
    expect(r).toEqual({ ok: true })
    expect(readFileSync(join(repo, 'a.txt'), 'utf8')).toBe('from A\n')
    expect(readFileSync(join(repo, 'only-a.txt'), 'utf8')).toBe('A\n')
    expect(readFileSync(join(repo, 'b.txt'), 'utf8')).toBe('from B too\n')
    expect(() => readFileSync(join(repo, 'only-b.txt'))).toThrow() // not chosen, not applied
  })

  it('applies nothing when one part does not apply, and leaves the worktrees alone', async () => {
    const { repo, base, a, b } = await duel()
    put(a, 'new-a.txt', 'A\n')
    put(b, 'new-b.txt', 'B\n')
    put(repo, 'new-b.txt', 'already here, untracked\n') // the repo has its own file in the way
    const before = g(repo, 'status', '--porcelain')
    const r = await applyMany(repo, base, [
      { worktree: a, paths: ['new-a.txt'] },
      { worktree: b, paths: ['new-b.txt'] },
    ])
    expect(r.ok).toBe(false)
    expect(g(repo, 'status', '--porcelain')).toBe(before)
    expect(() => readFileSync(join(repo, 'new-a.txt'))).toThrow() // the good part was not applied either
    expect(readFileSync(join(a, 'new-a.txt'), 'utf8')).toBe('A\n')
    expect(readFileSync(join(b, 'new-b.txt'), 'utf8')).toBe('B\n')
  })
})
