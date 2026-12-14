import type { LimitWindow } from '../../shared/api'

// A percentage for display: never NaN, never outside 0-100. null when there is nothing to show.
export const clampPct = (n: unknown): number | null =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : null

// Colour level of a meter: calm, then amber, then red.
export const level = (pct: number): 'ok' | 'warn' | 'bad' =>
  pct >= 92 ? 'bad' : pct >= 80 ? 'warn' : 'ok'

const pad = (n: number) => String(n).padStart(2, '0')

// "14:20" when the reset is later today, "Tue 09:00" otherwise (local time).
export function formatReset(resetsAtSec: number, now = Date.now()): string {
  const at = new Date(resetsAtSec * 1000)
  const t = `${pad(at.getHours())}:${pad(at.getMinutes())}`
  const today = new Date(now)
  const same = at.toDateString() === today.toDateString()
  return same ? t : `${at.toLocaleDateString('en', { weekday: 'short' })} ${t}`
}

// What the usage meter shows. The weekly window appears only when it is getting full,
// since the 5-hour one is the one people run into.
export function limitText(
  five: LimitWindow | undefined,
  week: LimitWindow | undefined,
  now = Date.now(),
) {
  const parts: string[] = []
  if (five)
    parts.push(`5-hour window: ${five.used}% used, resets ${formatReset(five.resetsAt, now)}`)
  if (week) parts.push(`Weekly: ${week.used}% used, resets ${formatReset(week.resetsAt, now)}`)
  return {
    title: parts.join('\n'),
    showWeek: !!week && week.used >= 70,
    worst: Math.max(five?.used ?? 0, week && week.used >= 70 ? week.used : 0),
  }
}

export const tokenText = (t: { used: number; size: number } | undefined) =>
  t ? `${t.used.toLocaleString('en')} of ${t.size.toLocaleString('en')} tokens` : undefined

// "2 working", "1 waiting" ... for the right side of the footer.
export function summarize(groups: Array<{ state: string }>) {
  const n = (s: string) => groups.filter((g) => g.state === s).length
  return { working: n('working'), waiting: n('waiting') }
}
