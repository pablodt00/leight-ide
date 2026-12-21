import { describe, expect, it } from 'vitest'
import { language } from '../src/renderer/src/lang'

describe('language', () => {
  it('picks a language for known files', () => {
    for (const f of [
      'a.rs',
      'a.go',
      'a.cpp',
      'a.h',
      'A.java',
      'a.yml',
      'a.sql',
      'a.svg',
      'a.php',
      'a.sh',
      'a.toml',
      'a.rb',
      'src/Dockerfile',
      'a.ts',
    ])
      expect(language(f), f).not.toEqual([])
  })
  it('leaves unknown files as plain text', () => {
    expect(language('a.xyz')).toEqual([])
    expect(language('README')).toEqual([])
  })
})
