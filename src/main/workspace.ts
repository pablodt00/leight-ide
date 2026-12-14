import { relative } from 'node:path'
import type { ChangedFile, FileDiff } from '../shared/api'
import * as git from './git'

// A workspace is a folder that is not a repository itself but holds several. Everything the UI
// shows is addressed by a path relative to that folder ("api/src/x.ts"); these helpers map it back.

export const repoName = (root: string, repo: string) => relative(root, repo)

// The repo a workspace path belongs to (the longest match), and the path inside it.
export function splitPath(
  root: string,
  repos: string[],
  rel: string,
): { repo: string; rest: string } | null {
  let best: { repo: string; rest: string } | null = null
  for (const repo of repos) {
    const name = repoName(root, repo)
    if (rel.startsWith(name + '/') && (!best || repo.length > best.repo.length))
      best = { repo, rest: rel.slice(name.length + 1) }
  }
  return best
}

export async function statusAll(root: string, repos: string[]): Promise<ChangedFile[]> {
  const lists = await Promise.all(
    repos.map(async (repo) => {
      const name = repoName(root, repo)
      const files = await git.status(repo).catch(() => [])
      return files.map((f) => ({
        ...f,
        path: `${name}/${f.path}`,
        ...(f.oldPath && { oldPath: `${name}/${f.oldPath}` }),
      }))
    }),
  )
  return lists.flat().sort((a, b) => a.path.localeCompare(b.path))
}

export async function diffAny(root: string, repos: string[], rel: string): Promise<FileDiff> {
  const hit = splitPath(root, repos, rel)
  if (!hit) return { path: rel, patch: '', binary: false, tooLarge: false }
  return { ...(await git.diffFile(hit.repo, hit.rest)), path: rel }
}

export async function listFilesAll(root: string, repos: string[]): Promise<string[]> {
  const lists = await Promise.all(
    repos.map(async (repo) => {
      const name = repoName(root, repo)
      return (await git.listFiles(repo).catch(() => [])).map((f) => `${name}/${f}`)
    }),
  )
  return lists.flat().sort()
}

// One text for an agent to read: each repository's change under a heading, size-capped overall.
export async function fullDiffAll(
  root: string,
  repos: string[],
  maxBytes = 200_000,
): Promise<string> {
  const parts: string[] = []
  let left = maxBytes
  for (const repo of repos) {
    if (left <= 0) break
    const d = (await git.fullDiff(repo, undefined, left).catch(() => '')).trim()
    if (!d) continue
    parts.push(`### Repository: ${repoName(root, repo)}\n${d}`)
    left -= d.length
  }
  return parts.join('\n\n')
}
