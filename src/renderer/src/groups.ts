import type { AgentState, Session } from '../../shared/api'

// One rail row per normal session, and one per duel (its two sessions are shown together).
export interface Group {
  key: string
  title: string
  state: AgentState // the most urgent of the group
  select: string // session id to select
  ids: string[]
  duelId: string | null
  a: Session | null
  b: Session | null
}

const URGENCY: AgentState[] = ['waiting', 'working', 'idle', 'exited']
const worst = (l: Session[]): AgentState =>
  URGENCY.find((s) => l.some((x) => x.state === s)) ?? 'idle'

export function groupSessions(sessions: Session[]): Group[] {
  const out: Group[] = []
  const seen = new Map<string, Group>()
  for (const s of sessions) {
    if (!s.duelId) {
      out.push({
        key: s.id,
        title: s.title,
        state: s.state,
        select: s.id,
        ids: [s.id],
        duelId: null,
        a: null,
        b: null,
      })
      continue
    }
    if (seen.has(s.duelId)) continue
    const side = sessions.filter((x) => x.duelId === s.duelId)
    const a = side.find((x) => x.side === 'a') ?? null
    const b = side.find((x) => x.side === 'b') ?? null
    const first = a ?? side[0]!
    const g: Group = {
      key: s.duelId,
      title: first.title,
      state: worst(side),
      select: first.id,
      ids: side.map((x) => x.id),
      duelId: s.duelId,
      a,
      b,
    }
    seen.set(s.duelId, g)
    out.push(g)
  }
  return out
}
