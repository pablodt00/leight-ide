import { describe, expect, it } from 'vitest'
import { contentSecurityPolicy } from '../src/main/csp'

describe('contentSecurityPolicy', () => {
  it('blocks everything by default in production', () => {
    const csp = contentSecurityPolicy(false)
    expect(csp).toContain("default-src 'none'")
    expect(csp).toContain("connect-src 'none'")
    expect(csp).toContain("script-src 'self';")
    expect(csp).not.toContain('unsafe-eval')
  })

  it('only adds the dev websocket in dev', () => {
    const csp = contentSecurityPolicy(true)
    expect(csp).toContain("script-src 'self';")
    expect(csp).toContain('ws://localhost:*')
    expect(csp).not.toContain('unsafe-eval')
  })
})
