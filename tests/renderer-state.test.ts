import { expect, it } from 'vitest'
import { dirtyTabs, firstOf, shallow, type State, type Tab } from '../src/renderer/src/store'
import type { Session } from '../src/shared/api'
import { prunePicks } from '../src/renderer/src/picks'
import { fuzzyTop } from '../src/renderer/src/fuzzy'

const tab = (path: string, dirty: boolean) => ({ path, dirty }) as Tab

it('lists only the tabs with unsaved edits', () => {
  const s = { tabs: [tab('a', false), tab('b', true)] } as State
  expect(dirtyTabs(s).map((t) => t.path)).toEqual(['b'])
})

it('shallow compares one level', () => {
  expect(shallow({ a: 1, b: [1] }, { a: 1, b: [1] })).toBe(false) // different array identity
  const arr = [1]
  expect(shallow({ a: 1, b: arr }, { a: 1, b: arr })).toBe(true)
  expect(shallow({ a: 1 }, { a: 2 })).toBe(false)
  expect(shallow(null, null)).toBe(true)
})

it('drops picks for files that left their side', () => {
  const p = { x: 'a', y: 'b', z: 'a' } as const
  expect(prunePicks(p, { a: ['x'], b: ['y'] })).toEqual({ x: 'a', y: 'b' })
  expect(prunePicks(p, { a: ['x', 'z'], b: ['y'] })).toBe(p)
})

it('finds the best files of a long list', () => {
  const files = Array.from({ length: 5000 }, (_, i) => `src/dir${i}/file${i}.ts`)
  files.push('src/main/ipc.ts')
  const lower = files.map((f) => f.toLowerCase())
  expect(fuzzyTop(files, lower, 'ipc', 3)[0]).toBe('src/main/ipc.ts')
  expect(fuzzyTop(files, lower, '', 50)).toHaveLength(50)
  expect(fuzzyTop(files, lower, 'zzzz', 50)).toEqual([])
})

it("picks a session of the open folder, never another folder's", () => {
  const ss = [
    { id: 'a', root: '/one' },
    { id: 'b', root: '/two' },
  ] as Session[]
  expect(firstOf(ss, '/two')).toBe('b')
  expect(firstOf(ss, '/three')).toBeNull()
  expect(firstOf(ss, undefined)).toBeNull()
})
