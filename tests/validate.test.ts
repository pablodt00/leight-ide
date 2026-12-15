import { describe, expect, it } from 'vitest'
import { cleanFindings, oneLine, oneOf, pathspec, str, strs } from '../src/main/validate'

describe('IPC argument checks', () => {
  it('str accepts short strings only', () => {
    expect(str('ok')).toBe('ok')
    expect(() => str(1)).toThrow('Invalid argument')
    expect(() => str('a\0b')).toThrow('Invalid argument')
    expect(() => str('abc', 2)).toThrow('Invalid argument')
  })

  it('strs checks every item and the count', () => {
    expect(strs(['a', 'b'])).toEqual(['a', 'b'])
    expect(() => strs('a')).toThrow('Invalid argument')
    expect(() => strs(['a', 2])).toThrow('Invalid argument')
    expect(() => strs(['a', 'b'], 1)).toThrow('Invalid argument')
  })

  it('pathspec allows relative paths only', () => {
    expect(pathspec('src/a.ts')).toBe('src/a.ts')
    expect(pathspec('a..b/c')).toBe('a..b/c')
    for (const p of ['/etc/passwd', '../x', 'a/../../x', ':(glob)*'])
      expect(() => pathspec(p)).toThrow('Invalid path')
  })

  it('oneLine flattens line breaks and refuses control characters', () => {
    expect(oneLine('fix\nthis\tnow\r\n')).toBe('fix this now ')
    expect(() => oneLine('a\x1b[2Jb')).toThrow('Invalid argument')
    expect(() => oneLine('a\x7fb')).toThrow('Invalid argument')
  })

  it('oneOf accepts listed values only', () => {
    expect(oneOf('a', ['a', 'b'])).toBe('a')
    expect(() => oneOf('c', ['a', 'b'])).toThrow('Invalid argument')
    expect(() => oneOf(undefined, ['a'])).toThrow('Invalid argument')
  })

  it('cleanFindings keeps known fields, caps sizes and fixes bad values', () => {
    const out = cleanFindings([
      { severity: 'high', file: 'a.ts', line: 3, text: 'x', extra: 'dropped' },
      { severity: 'evil', file: 7, line: 1.5, text: 'y'.repeat(700) },
    ])
    expect(out[0]).toEqual({ severity: 'high', file: 'a.ts', line: 3, text: 'x' })
    expect(out[1]).toEqual({ severity: 'check', file: '7', line: null, text: 'y'.repeat(600) })
    expect(cleanFindings('nope')).toEqual([])
    expect(cleanFindings(Array(60).fill({}))).toHaveLength(50)
  })
})
