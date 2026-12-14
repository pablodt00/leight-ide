import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { diffAny, fullDiffAll, listFilesAll, splitPath, statusAll } from '../src/main/workspace'
import { g, mkRepo, put, tmp } from './helpers'

function makeWorkspace() {
  const root = tmp('leight-wsp-')
  const api = join(root, 'api')
  const web = join(root, 'team', 'web')
  for (const r of [api, web]) {
    put(r, 'a.txt', 'one\n')
    g(r, 'init', '-q', '-b', 'main')
    g(r, 'config', 'user.email', 't@example.com')
    g(r, 'config', 'user.name', 'T')
    g(r, 'add', '-A')
    g(r, 'commit', '-qm', 'init')
  }
  return { root, repos: [api, web] }
}

describe('workspace', () => {
  it('maps workspace paths to the right repo, longest match first', () => {
    const { root, repos } = makeWorkspace()
    expect(splitPath(root, repos, 'api/src/x.ts')).toEqual({ repo: repos[0], rest: 'src/x.ts' })
    expect(splitPath(root, repos, 'team/web/a.txt')).toEqual({ repo: repos[1], rest: 'a.txt' })
    expect(splitPath(root, repos, 'apix/a.txt')).toBeNull()
    expect(splitPath(root, repos, 'other/a.txt')).toBeNull()
  })

  it('shows changes, diffs, files and one reviewable text across repos', async () => {
    const { root, repos } = makeWorkspace()
    put(repos[0]!, 'a.txt', 'one\ntwo\n')
    put(repos[1]!, 'new.txt', 'hello\n')
    const files = await statusAll(root, repos)
    expect(files.map((f) => [f.path, f.status])).toEqual([
      ['api/a.txt', 'M'],
      ['team/web/new.txt', '?'],
    ])
    expect((await diffAny(root, repos, 'api/a.txt')).patch).toContain('+two')
    expect((await diffAny(root, repos, 'team/web/new.txt')).patch).toContain('+hello')
    expect((await diffAny(root, repos, 'nope/x')).patch).toBe('')
    expect(await listFilesAll(root, repos)).toEqual([
      'api/a.txt',
      'team/web/a.txt',
      'team/web/new.txt',
    ])
    const all = await fullDiffAll(root, repos)
    expect(all).toContain('### Repository: api')
    expect(all).toContain('### Repository: team/web')
    expect(await fullDiffAll(root, [mkRepo()])).toBe('')
  })
})
