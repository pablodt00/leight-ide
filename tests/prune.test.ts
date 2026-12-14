import { existsSync, mkdirSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { pruneMerges } from '../src/main/sessions'
import { tmp } from './helpers'

it('removes only patch folders older than the limit', async () => {
  const root = tmp('leight-prune-')
  for (const name of ['old', 'new']) mkdirSync(join(root, name))
  const old = new Date(Date.now() - 30 * 86_400_000)
  utimesSync(join(root, 'old'), old, old)
  await pruneMerges(root, 14)
  expect(existsSync(join(root, 'old'))).toBe(false)
  expect(existsSync(join(root, 'new'))).toBe(true)
  await pruneMerges(join(root, 'missing'), 14) // a folder that does not exist is fine
})
