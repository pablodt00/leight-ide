import { describe, expect, it } from 'vitest'
import { formatReset, level, limitText, summarize, tokenText } from '../src/renderer/src/statusbar'

describe('footer helpers', () => {
  it('turns amber at 80 and red at 92', () => {
    expect([0, 79, 80, 91, 92, 100].map(level)).toEqual(['ok', 'ok', 'warn', 'warn', 'bad', 'bad'])
  })

  it('formats a reset time as today or weekday', () => {
    const now = new Date(2026, 11, 14, 10, 0).getTime()
    const later = new Date(2026, 11, 14, 14, 20).getTime() / 1000
    const tomorrow = new Date(2026, 11, 15, 9, 5).getTime() / 1000
    expect(formatReset(later, now)).toBe('14:20')
    expect(formatReset(tomorrow, now)).toMatch(/^[A-Z][a-z]{2} 09:05$/)
  })

  it('shows the weekly window only when it is getting full', () => {
    const now = new Date(2026, 11, 14, 10, 0).getTime()
    const at = new Date(2026, 11, 14, 14, 20).getTime() / 1000
    const calm = limitText({ used: 3, resetsAt: at }, { used: 21, resetsAt: at }, now)
    expect(calm.showWeek).toBe(false)
    expect(calm.worst).toBe(3)
    expect(calm.title).toContain('5-hour window: 3% used, resets 14:20')
    expect(calm.title).toContain('Weekly: 21% used')
    const busy = limitText({ used: 3, resetsAt: at }, { used: 85, resetsAt: at }, now)
    expect(busy.showWeek).toBe(true)
    expect(busy.worst).toBe(85)
    expect(limitText(undefined, undefined).title).toBe('')
  })

  it('counts what the agents are doing', () => {
    expect(
      summarize([
        { state: 'working' },
        { state: 'working' },
        { state: 'waiting' },
        { state: 'idle' },
      ]),
    ).toEqual({
      working: 2,
      waiting: 1,
    })
    expect(tokenText({ used: 44821, size: 1000000 })).toBe('44,821 of 1,000,000 tokens')
    expect(tokenText(undefined)).toBeUndefined()
  })
})

it('never shows NaN or an out-of-range percentage', async () => {
  const { clampPct } = await import('../src/renderer/src/statusbar')
  expect(clampPct(NaN)).toBeNull()
  expect(clampPct(undefined)).toBeNull()
  expect(clampPct('7')).toBeNull()
  expect(clampPct(140)).toBe(100)
  expect(clampPct(-3)).toBe(0)
  expect(clampPct(42)).toBe(42)
})
