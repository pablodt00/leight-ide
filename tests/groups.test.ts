import { describe, expect, it } from 'vitest'
import { groupSessions } from '../src/renderer/src/groups'
import {
  bySide,
  clearSide,
  pickCounts,
  pickSummary,
  takeAll,
  togglePick,
} from '../src/renderer/src/picks'
import type { Session } from '../src/shared/api'

const mk = (id: string, o: Partial<Session> = {}): Session => ({
  id,
  title: id,
  agent: 'claude',
  root: '/r',
  cwd: '/r',
  branch: 'main',
  worktree: null,
  baseCommit: 'x',
  state: 'idle',
  context: null,
  startedAt: 0,
  duelId: null,
  side: null,
  ...o,
})

describe('groupSessions', () => {
  it('keeps normal sessions and folds a duel into one entry', () => {
    const g = groupSessions([
      mk('n1'),
      mk('b', { duelId: 'd', side: 'b', state: 'waiting', title: 'tb' }),
      mk('a', { duelId: 'd', side: 'a', state: 'working', title: 'ta' }),
      mk('n2', { state: 'exited' }),
    ])
    expect(g.map((x) => x.key)).toEqual(['n1', 'd', 'n2'])
    expect(g[1]).toMatchObject({ title: 'ta', state: 'waiting', select: 'a', duelId: 'd' })
    expect(g[1]!.ids.sort()).toEqual(['a', 'b'])
  })
  it('picks working over idle, idle over exited', () => {
    const d = (x: Session['state'], y: Session['state']) =>
      groupSessions([
        mk('a', { duelId: 'd', side: 'a', state: x }),
        mk('b', { duelId: 'd', side: 'b', state: y }),
      ])[0]!.state
    expect(d('idle', 'working')).toBe('working')
    expect(d('exited', 'idle')).toBe('idle')
    expect(d('exited', 'exited')).toBe('exited')
  })
})

describe('picks', () => {
  it('moves a file between sides and unchecks on second click', () => {
    let p = togglePick({}, 'x', 'a')
    p = togglePick(p, 'x', 'b')
    expect(p).toEqual({ x: 'b' })
    expect(togglePick(p, 'x', 'b')).toEqual({})
  })
  it('take all steals from the other side; clear only removes one side', () => {
    const p = takeAll({ x: 'a', y: 'b', z: 'b' }, ['x', 'y'], 'b')
    expect(p).toEqual({ x: 'b', y: 'b', z: 'b' })
    expect(clearSide({ x: 'a', y: 'b' }, 'b')).toEqual({ x: 'a' })
  })
  it('counts and groups', () => {
    const p = { b: 'a', a: 'a', c: 'b' } as const
    expect(pickCounts(p)).toEqual({ a: 2, b: 1 })
    expect(pickSummary({ a: 'a' })).toBe('1 file from A, 0 from B')
    expect(bySide(p)).toEqual({ a: ['a', 'b'], b: ['c'] })
  })
})
