import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { commonDirs, loginShellPath, mergePath } from '../src/main/shellpath'

describe('PATH for an app started from the desktop menu', () => {
  it('merges lists in order without duplicates or empty entries', () => {
    expect(mergePath('/a:/b', undefined, '/b::/c', '')).toBe('/a:/b:/c')
  })

  it('includes the usual claude install folders', () => {
    expect(commonDirs('/h')).toEqual(expect.arrayContaining(['/h/.local/bin', '/h/.claude/local']))
  })

  it('reads the PATH from the login shell, ignoring what rc files print', async () => {
    const shell = join(mkdtempSync(join(tmpdir(), 'leight-shell-')), 'fake-shell')
    // Stands in for bash: prints rc noise, then runs the command with a PATH set by "~/.bashrc".
    writeFileSync(shell, '#!/bin/sh\necho "welcome!"\nPATH=/from/bashrc:$PATH\neval "$2"\n')
    chmodSync(shell, 0o755)
    const path = await loginShellPath(shell)
    expect(path.split(':')[0]).toBe('/from/bashrc')
    expect(path).not.toContain('welcome')
  })

  it('returns an empty PATH when the shell cannot run', async () => {
    expect(await loginShellPath('/nonexistent/shell')).toBe('')
  })
})
