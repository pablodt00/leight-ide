import { describe, expect, it } from 'vitest'
import { fuzzyFilter, fuzzyScore } from '../src/renderer/src/fuzzy'

describe('fuzzy', () => {
  it('matches subsequences case-insensitively', () => {
    expect(fuzzyScore('gc', 'Git: commit')).not.toBeNull()
    expect(fuzzyScore('xyz', 'Git: commit')).toBeNull()
  })
  it('ranks consecutive and word-start matches first', () => {
    const r = fuzzyFilter(
      ['Git: generate commit message', 'Git: commit', 'Settings'],
      'com',
      (x) => x,
    )
    expect(r[0]).toBe('Git: commit')
    expect(r).not.toContain('Settings')
  })
  it('returns everything for an empty query', () => {
    expect(fuzzyFilter(['a', 'b'], '  ', (x) => x)).toEqual(['a', 'b'])
  })
})
