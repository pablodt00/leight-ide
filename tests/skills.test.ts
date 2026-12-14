import { describe, expect, it } from 'vitest'
import {
  filterSkills,
  isValidSkill,
  moveSkill,
  splitSkill,
  toggleSkill,
} from '../src/renderer/src/skills'

describe('skills helpers', () => {
  it('toggles a name on and off, keeping order', () => {
    expect(toggleSkill(['a'], 'b')).toEqual(['a', 'b'])
    expect(toggleSkill(['a', 'b'], 'a')).toEqual(['b'])
  })
  it('moves chips and ignores moves past the ends', () => {
    expect(moveSkill(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c'])
    expect(moveSkill(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b'])
    const l = ['a', 'b']
    expect(moveSkill(l, 0, -1)).toBe(l)
    expect(moveSkill(l, 1, 1)).toBe(l)
  })
  it('validates custom names', () => {
    expect(isValidSkill('ponytail:ponytail')).toBe(true)
    expect(isValidSkill('my_skill'.replace('_', '-'))).toBe(true)
    for (const bad of ['', ' a', '-a', ':a', 'a b', 'a/b', 'a'.repeat(82)]) {
      expect(isValidSkill(bad)).toBe(false)
    }
    expect(isValidSkill('a'.repeat(81))).toBe(true)
  })
  it('filters by case-insensitive substring', () => {
    const all = ['ponytail:ponytail', 'humanizer:humanizer', 'init']
    expect(filterSkills(all, 'PONY')).toEqual(['ponytail:ponytail'])
    expect(filterSkills(all, 'iz')).toEqual(['humanizer:humanizer'])
    expect(filterSkills(all, ' ')).toEqual(all)
  })
  it('splits the plugin prefix from the name', () => {
    expect(splitSkill('ponytail:ponytail')).toEqual({ prefix: 'ponytail:', name: 'ponytail' })
    expect(splitSkill('init')).toEqual({ prefix: '', name: 'init' })
  })
})
