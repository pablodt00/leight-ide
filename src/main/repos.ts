import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'

// Git repositories one or two levels inside a folder (names only; nothing in them is read or run).
export async function findRepos(dir: string): Promise<string[]> {
  const out: string[] = []
  const skip = (n: string) => n === 'node_modules' || n.startsWith('.')
  const dirs = async (d: string) =>
    (await readdir(d, { withFileTypes: true }).catch(() => [])).filter(
      (e) => e.isDirectory() && !skip(e.name),
    )
  for (const a of await dirs(dir)) {
    const pa = join(dir, a.name)
    if (existsSync(join(pa, '.git'))) out.push(pa)
    else
      for (const b of await dirs(pa))
        if (existsSync(join(pa, b.name, '.git'))) out.push(join(pa, b.name))
    if (out.length >= 60) break
  }
  return out.sort()
}
