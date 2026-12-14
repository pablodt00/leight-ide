import { expect, it } from 'vitest'
import { detectEol } from '../src/renderer/src/eol'

it('uses CRLF only when every line break is CRLF', () => {
  expect(detectEol('a\r\nb\r\n')).toBe('\r\n')
  expect(detectEol('a\nb\n')).toBe('\n')
  expect(detectEol('a\r\nb\n')).toBe('\n')
  expect(detectEol('a\r\nb\rc')).toBe('\n')
  expect(detectEol('no breaks')).toBe('\n')
})
