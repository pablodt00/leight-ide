import { existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sweepStale } from '../src/main/spool'
import { tmp } from './helpers'

describe('sweepStale', () => {
  it('removes temp folders of Leight processes that are gone, and nothing else', async () => {
    const dir = tmp()
    const dead = 4_194_305 // above Linux's highest possible pid
    const names = [
      `leight-${dead}-abc123`,
      `leight-neutral-${dead}-Xy9Zq1`,
      `leight-${process.pid}-abc123`, // still running
      'leight-abc123', // no pid: left alone
      'other-1-abc123',
    ]
    for (const n of names) mkdirSync(join(dir, n))
    await sweepStale(dir)
    expect(names.map((n) => existsSync(join(dir, n)))).toEqual([false, false, true, true, true])
  })
})
