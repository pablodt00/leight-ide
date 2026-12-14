import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findRepos } from '../src/main/repos'
import { g, mkRepo, put, tmp } from './helpers'

describe('findRepos', () => {
  it('finds repositories one and two levels down, and skips noise', async () => {
    const dir = tmp('leight-ws-')
    for (const p of ['api', 'team/web', 'node_modules/dep', '.hidden/x', 'plain']) {
      put(dir, join(p, 'f.txt'), 'x')
    }
    for (const p of ['api', 'team/web', 'node_modules/dep', '.hidden/x'])
      g(join(dir, p), 'init', '-q')
    expect(await findRepos(dir)).toEqual([join(dir, 'api'), join(dir, 'team/web')])
    expect(await findRepos(mkRepo())).toEqual([])
    expect(existsSync(join(dir, 'plain', '.git'))).toBe(false)
  })
})
