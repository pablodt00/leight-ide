import { describe, expect, it } from 'vitest'
import { branch, branches, createBranch, switchBranch } from '../src/main/git'
import { g, mkRepo, put } from './helpers'

describe('branches', () => {
  it('lists, creates and switches', async () => {
    const dir = mkRepo()
    await createBranch(dir, 'feature/x')
    expect(await branch(dir)).toBe('feature/x')
    const b = await branches(dir)
    expect(b.current).toBe('feature/x')
    expect(b.branches.sort()).toEqual(['feature/x', 'main'])
    await switchBranch(dir, 'main')
    expect(await branch(dir)).toBe('main')
  })

  it('refuses bad names, unknown branches and duplicates', async () => {
    const dir = mkRepo()
    await expect(createBranch(dir, '--orphan')).rejects.toThrow()
    await expect(createBranch(dir, 'a b')).rejects.toThrow('not a valid branch name')
    await expect(createBranch(dir, 'main')).rejects.toThrow('already exists')
    await expect(switchBranch(dir, 'nope')).rejects.toThrow('no branch')
    await expect(switchBranch(dir, '-f')).rejects.toThrow()
  })

  it('carries uncommitted changes along but never overwrites them', async () => {
    const dir = mkRepo()
    g(dir, 'switch', '-c', 'other')
    put(dir, 'a.txt', 'other side\n')
    g(dir, 'commit', '-qam', 'other change')
    g(dir, 'switch', 'main')
    put(dir, 'a.txt', 'my unsaved work\n')
    await expect(switchBranch(dir, 'other')).rejects.toThrow()
    expect(await branch(dir)).toBe('main')
    put(dir, 'b.txt', 'bee edited\n') // a file the branches agree on is carried over
    g(dir, 'checkout', '--', 'a.txt')
    await switchBranch(dir, 'other')
    expect(await branch(dir)).toBe('other')
  })
})
