export type Side = 'a' | 'b'
export type Picks = Record<string, Side>

// Taking a file from one side takes it away from the other; checking it again clears it.
export function togglePick(picks: Picks, path: string, side: Side): Picks {
  const next = { ...picks }
  if (next[path] === side) delete next[path]
  else next[path] = side
  return next
}

export function takeAll(picks: Picks, paths: string[], side: Side): Picks {
  const next = { ...picks }
  for (const p of paths) next[p] = side
  return next
}

// Removes the picks of one side only.
export function clearSide(picks: Picks, side: Side): Picks {
  return Object.fromEntries(Object.entries(picks).filter(([, s]) => s !== side))
}

export function pickCounts(picks: Picks): { a: number; b: number } {
  const v = Object.values(picks)
  return { a: v.filter((s) => s === 'a').length, b: v.filter((s) => s === 'b').length }
}

export function pickSummary(picks: Picks): string {
  const c = pickCounts(picks)
  return `${c.a} file${c.a === 1 ? '' : 's'} from A, ${c.b} from B`
}

export function bySide(picks: Picks): Record<Side, string[]> {
  const out: Record<Side, string[]> = { a: [], b: [] }
  for (const p of Object.keys(picks).sort()) out[picks[p]!].push(p)
  return out
}

// Drops picks for files that are no longer in the side they were taken from.
export function prunePicks(picks: Picks, files: Record<Side, string[]>): Picks {
  const keep = Object.entries(picks).filter(([p, s]) => files[s].includes(p))
  return keep.length === Object.keys(picks).length ? picks : Object.fromEntries(keep)
}
