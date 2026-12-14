import { describe, expect, it } from 'vitest'
import { PANELS, clampWidth, keyWidth } from '../src/renderer/src/panels'
import { isPreset, modelLabel, validModel } from '../src/renderer/src/models'

const a = PANELS.aside // 260..900

describe('panel widths', () => {
  it('clamps to min and max and ignores NaN', () => {
    expect(clampWidth(10, a)).toBe(260)
    expect(clampWidth(5000, a)).toBe(900)
    expect(clampWidth(400.4, a)).toBe(400)
    expect(clampWidth(NaN, a)).toBe(a.def)
  })
  it('steps 16px, mirrored for a panel on the right of its handle', () => {
    expect(keyWidth('ArrowRight', 400, a, 1)).toBe(416)
    expect(keyWidth('ArrowLeft', 400, a, 1)).toBe(384)
    expect(keyWidth('ArrowLeft', 400, a, -1)).toBe(416)
    expect(keyWidth('ArrowLeft', 262, a, 1)).toBe(260)
  })
  it('Home and End jump to the limits; other keys do nothing', () => {
    expect(keyWidth('Home', 400, a, 1)).toBe(260)
    expect(keyWidth('End', 400, a, 1)).toBe(900)
    expect(keyWidth('a', 400, a, 1)).toBeNull()
  })
})

describe('models', () => {
  it('knows presets and labels', () => {
    expect(isPreset('')).toBe(true)
    expect(isPreset('claude-x')).toBe(false)
    expect(modelLabel('')).toBe('Default model')
    expect(modelLabel('opus')).toBe('Opus')
    expect(modelLabel(' claude-opus-4 ')).toBe('claude-opus-4')
  })
  it('validates custom ids like main does', () => {
    expect(validModel('')).toBe(true)
    expect(validModel('claude-opus-4-5[1m]')).toBe(true)
    expect(validModel('-bad')).toBe(false)
    expect(validModel('has space')).toBe(false)
  })
})
