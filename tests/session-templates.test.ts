import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { cleanTemplates, getTemplates, setTemplates } from '../src/main/store'
import {
  BUILTIN_TEMPLATES,
  firstPlaceholder,
  hasPlaceholder,
  mergeTemplates,
} from '../src/renderer/src/templates'

describe('session template storage', () => {
  it('round-trips, trims, and deletes the file when emptied', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'leight-tpl-'))
    expect(await getTemplates(dir)).toEqual([])
    await setTemplates(dir, [{ name: ' Review ', prompt: ' Review {{n}} ' }])
    expect(await getTemplates(dir)).toEqual([{ name: 'Review', prompt: 'Review {{n}}' }])
    await setTemplates(dir, [])
    expect(await getTemplates(dir)).toEqual([])
  })
  it('rejects bad input', () => {
    for (const bad of [
      'x',
      [{ name: '', prompt: 'a' }],
      [{ name: 'a', prompt: ' ' }],
      [{ name: 'a'.repeat(61), prompt: 'a' }],
      [{ name: 'a', prompt: 'a'.repeat(8001) }],
      [{ name: 1, prompt: 'a' }],
      [null],
    ])
      expect(() => cleanTemplates(bad)).toThrow()
  })
})

describe('session template helpers', () => {
  it('finds the first placeholder', () => {
    expect(firstPlaceholder('Review {{number}} now')).toEqual([7, 17])
    expect(firstPlaceholder('no placeholder, just { braces }')).toBeNull()
    expect(hasPlaceholder('a {{b}}')).toBe(true)
    expect(hasPlaceholder('a {b}')).toBe(false)
  })
  it('lets a later template with the same name win', () => {
    const merged = mergeTemplates(BUILTIN_TEMPLATES, [{ name: 'Fix CI', prompt: 'mine' }])
    expect(merged.find((t) => t.name === 'Fix CI')?.prompt).toBe('mine')
    expect(merged).toHaveLength(BUILTIN_TEMPLATES.length)
  })
})
