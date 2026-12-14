import { describe, expect, it } from 'vitest'
import { scanSecrets } from '../src/main/secrets'

describe('scanSecrets', () => {
  const cases: [string, string][] = [
    ['private key', '-----BEGIN RSA PRIVATE KEY-----'],
    ['AWS access key id', 'id = AKIAABCDEFGHIJKLMNOP'],
    ['GitHub token', 'ghp_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'],
    ['Slack token', 'xoxb-1234567890-abcdefghij'],
    ['Stripe live key', 'sk_live_' + 'abcdefghijklmnop1234'],
    ['JWT', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghij123456'],
    ['API key (sk-)', 'sk-ant-api03-abcdefghijklmnopqrstuv'],
    ['hard-coded secret', 'const apiKey = "abcd1234efgh5678ijkl"'],
    ['Google API key', 'key=AIza' + 'SyA1B2C3D4E5F6G7H8I9J0K1L2M3N4O5P6Q'],
    ['npm token', 'npm_' + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'],
    ['password in a URL', 'DATABASE_URL=postgres://admin:s3cr3tP4ss@db.internal:5432/app'],
    ['secret in a settings line', 'API_KEY=3f9a8c7b6d5e4f3a2b1c0d9e'],
    ['secret in a settings line', 'password: hunter2hunter2hunter2xyz'],
  ]
  it.each(cases)('finds %s', (kind, line) => {
    expect(scanSecrets(`ok\n${line}\n`)).toEqual([{ line: 2, kind }])
  })

  it('never returns the value', () => {
    const hits = scanSecrets('password = "supersecretvalue12345"')
    expect(JSON.stringify(hits)).not.toContain('supersecret')
  })

  it('has few false positives', () => {
    const text = [
      'const token = getToken()',
      'password = "short"',
      'const api_key = "your-api-key-goes-here"',
      'task-list-sk-learn',
      'https://example.com/a/b',
      'const id = "0123456789abcdef"',
    ].join('\n')
    expect(scanSecrets(text)).toEqual([])
  })

  it('does not flag common code that only looks like a setting', () => {
    const text = [
      'password: process.env.DATABASE_PASSWORD_FOR_PRODUCTION',
      'API_KEY=your-key-here-please-change',
      'token: string',
      'postgres://user:password@localhost/db',
      'postgres://user@localhost/db',
      'secret = ${SECRET_FROM_VAULT_AT_RUNTIME}',
    ].join('\n')
    expect(scanSecrets(text)).toEqual([])
  })

  it('stays fast on a hostile 200 KB line', () => {
    const t0 = Date.now()
    scanSecrets('token'.repeat(40_000))
    scanSecrets('a'.repeat(200_000))
    expect(Date.now() - t0).toBeLessThan(500)
  })

  it('scans removed and context lines of a diff too, since the model reads all of them', () => {
    const diff = [
      'diff --git a/x b/x',
      '--- a/x',
      '+++ b/x',
      '@@ -1,2 +1,2 @@',
      '-token = "abcd1234efgh5678ijkl"',
      ' context AKIAABCDEFGHIJKLMNOP',
      '+token = "abcd1234efgh5678ijkl"',
    ].join('\n')
    expect(scanSecrets(diff)).toEqual([
      { line: 5, kind: 'hard-coded secret' },
      { line: 6, kind: 'AWS access key id' },
      { line: 7, kind: 'hard-coded secret' },
    ])
    // file name header lines are not content
    expect(scanSecrets('diff --git a/AKIAABCDEFGHIJKLMNOP b/x\n@@ -1 +1 @@\n+ok')).toEqual([])
  })
})
