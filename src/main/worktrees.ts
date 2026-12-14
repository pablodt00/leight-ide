import { basename, join } from 'node:path'

const safe = (s: string) => s.replace(/[^\w.-]/g, '_')

// Nothing is created here; the caller makes the directory via git worktree add.
export function worktreeRoot(dataDir: string, repoRoot: string, id: string): string {
  return join(dataDir, 'worktrees', `${safe(basename(repoRoot))}-${safe(id)}`)
}

export function branchName(id: string, suffix: string): string {
  return `leight/${safe(id)}-${safe(suffix)}`
}
