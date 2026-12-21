import { describe, expect, it } from 'vitest'
import { mergeFindings, reviewNotesText, suggestionText } from '../src/renderer/src/review'
import type { Finding } from '../src/shared/api'

const f = (p: Partial<Finding> = {}): Finding => ({
  severity: 'high',
  file: 'src/a.ts',
  line: 12,
  text: 'Missing check.',
  ...p,
})

describe('suggestionText', () => {
  it('frames the finding as an optional suggestion on one line', () => {
    expect(suggestionText(f())).toBe(
      'A second reviewer noted something you may want to weigh. Use your judgment, and disagree if you think it is wrong. [high src/a.ts:12] Missing check.',
    )
  })
  it('handles a null line, an empty file, or both', () => {
    expect(suggestionText(f({ line: null }))).toContain('[high src/a.ts] ')
    expect(suggestionText(f({ file: '' }))).toContain('[high line 12] ')
    expect(suggestionText(f({ file: '', line: null }))).toContain('[high] ')
  })
  it('never contains a newline or control character', () => {
    const t = suggestionText(f({ text: 'a\nb\r\n\u001b[31mc\td' }))
    expect(t).not.toMatch(/[\x00-\x1f\x7f]/) // eslint-disable-line no-control-regex
    expect(t.endsWith('a b [31mc d')).toBe(true)
  })
})

describe('mergeFindings', () => {
  it('keeps old state, adds only new findings as fresh', () => {
    const first = mergeFindings([], [f(), f({ line: 3 })])
    first[0]!.sentAt = 5
    first[1]!.dismissed = true
    const next = mergeFindings(first, [f(), f({ text: 'Other' })])
    expect(next).toHaveLength(3)
    expect(next[0]).toMatchObject({ sentAt: 5, fresh: false })
    expect(next[1]).toMatchObject({ dismissed: true, fresh: false })
    expect(next[2]).toMatchObject({ id: 3, fresh: true, sentAt: null })
  })
})

describe('reviewNotesText', () => {
  it('lists every note on one line with file, line and code', () => {
    const t = reviewNotesText([
      { file: 'a.ts', line: 3, removed: false, code: 'x = 1', text: 'why?\nexplain' },
      { file: 'b.ts', line: 9, removed: true, code: 'y', text: 'keep it' },
    ])
    expect(t).not.toMatch(/[\x00-\x1f\x7f]/) // eslint-disable-line no-control-regex
    expect(t).toContain('2 comments')
    expect(t).toContain('1) a.ts:3 `x = 1` - why? explain')
    expect(t).toContain('2) b.ts:9 (removed line) `y` - keep it')
  })
})
