import { lstat, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

export function isInside(root: string, p: string): boolean {
  const rel = relative(root, p)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

// Real path of p, or of its nearest existing parent plus the missing rest.
async function realOrParent(p: string): Promise<string> {
  try {
    return await realpath(p)
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code !== 'ENOENT' && code !== 'ENOTDIR') throw e
    // a dangling symlink exists but points nowhere yet: writing through it could escape
    if (
      await lstat(p).then(
        () => true,
        () => false,
      )
    )
      throw new Error('Path is outside the project', { cause: e })
    const parent = dirname(p)
    if (parent === p) throw e
    return join(await realOrParent(parent), basename(p))
  }
}

export async function confine(roots: string[], p: string): Promise<string> {
  if (!roots[0]) throw new Error('Path is outside the project')
  const real = await realOrParent(resolve(roots[0], p))
  for (const root of roots) {
    if (isInside(await realpath(root), real)) return real
  }
  throw new Error('Path is outside the project')
}
