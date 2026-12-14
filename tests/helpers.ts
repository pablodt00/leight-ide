import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

// Nothing global is read or written by git in tests.
const home = mkdtempSync(join(tmpdir(), 'leight-home-'))
process.env.HOME = home
process.env.GIT_CONFIG_GLOBAL = '/dev/null'
process.env.GIT_CONFIG_NOSYSTEM = '1'

export const tmp = (name = 'leight-t-') => mkdtempSync(join(tmpdir(), name))

export function g(dir: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: dir, encoding: 'utf8' })
}

export function put(dir: string, rel: string, content: string | Buffer): void {
  mkdirSync(dirname(join(dir, rel)), { recursive: true })
  writeFileSync(join(dir, rel), content)
}

export function mkRepo(commit = true, bare = false): string {
  const dir = tmp()
  g(dir, 'init', ...(bare ? ['--bare'] : []), '-b', 'main')
  g(dir, 'config', 'user.name', 'T')
  g(dir, 'config', 'user.email', 't@example.com')
  if (commit) {
    put(dir, 'a.txt', 'one\ntwo\n')
    put(dir, 'b.txt', 'bee\n')
    g(dir, 'add', '-A')
    g(dir, 'commit', '-m', 'init')
  }
  return dir
}
