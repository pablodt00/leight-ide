import { mkdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { confine, isInside } from '../src/main/paths'
import { put, tmp } from './helpers'

describe('confine', () => {
  const root = tmp()
  const outside = tmp()
  put(root, 'src/a.ts', 'x')
  put(outside, 'secret.txt', 's')
  symlinkSync(outside, join(root, 'link'))
  symlinkSync(join(outside, 'nope'), join(root, 'dangling'))
  mkdirSync(join(root, 'real'))

  it('allows files inside, relative or absolute, existing or new', async () => {
    const real = await confine([root], 'src/a.ts')
    expect(real.endsWith('/src/a.ts')).toBe(true)
    expect(await confine([root], join(root, 'src/a.ts'))).toBe(real)
    expect((await confine([root], 'real/new/file.ts')).endsWith('/real/new/file.ts')).toBe(true)
  })

  it('rejects .. and absolute escapes', async () => {
    await expect(confine([root], '../x')).rejects.toThrow('Path is outside the project')
    await expect(confine([root], 'src/../../x')).rejects.toThrow('Path is outside the project')
    await expect(confine([root], '/etc/passwd')).rejects.toThrow('Path is outside the project')
  })

  it('rejects symlinks pointing outside', async () => {
    await expect(confine([root], 'link/secret.txt')).rejects.toThrow('outside')
    await expect(confine([root], 'link/new.txt')).rejects.toThrow('outside')
    await expect(confine([root], 'dangling')).rejects.toThrow('outside')
  })

  it('accepts several roots', async () => {
    expect(await confine([root, outside], join(outside, 'secret.txt'))).toContain('secret.txt')
  })

  it('isInside is not fooled by prefixes', () => {
    expect(isInside('/a/b', '/a/b/c')).toBe(true)
    expect(isInside('/a/b', '/a/bc')).toBe(false)
    expect(isInside('/a/b', '/a')).toBe(false)
  })
})
