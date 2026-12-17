import { describe, expect, it } from 'vitest'
import { isPrLink, prLink } from '../src/shared/prlink'

const OUT = `remote:
remote: Create a pull request for 'feat/x' on GitHub by visiting:
remote:      https://github.com/acme/app/pull/new/feat/x
remote:
To github.com:acme/app.git`

describe('prLink', () => {
  it('finds the create-PR link in push output', () => {
    expect(prLink(OUT)).toBe('https://github.com/acme/app/pull/new/feat/x')
  })
  it('finds an existing PR link', () => {
    expect(prLink('see https://github.com/acme/app/pull/12 now')).toBe(
      'https://github.com/acme/app/pull/12',
    )
  })
  it('ignores other hosts and plain output', () => {
    expect(prLink('https://evil.example/github.com/a/b/pull/1')).toBeNull()
    expect(prLink('https://gitlab.com/a/b/pull/new/x')).toBeNull()
    expect(prLink('Everything up-to-date')).toBeNull()
  })
  it('isPrLink accepts only the bare link', () => {
    expect(isPrLink('https://github.com/a/b/pull/3')).toBe(true)
    expect(isPrLink('https://github.com/a/b/pull/3 && calc')).toBe(false)
    expect(isPrLink('javascript:alert(1)')).toBe(false)
  })
})
