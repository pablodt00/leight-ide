import { execFile, type ExecFileException } from 'node:child_process'
import { existsSync } from 'node:fs'
import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ChangedFile, FileDiff, FileStatus, GitStatus } from '../shared/api'

const MAX_BUFFER = 64 * 1024 * 1024
const PATCH_LIMIT = 1024 * 1024
const FILE_LIMIT = 2 * 1024 * 1024
const SAFE = ['-c', 'core.fsmonitor=false', '-c', 'core.quotepath=off', '--no-pager']
const NO_EXT = ['--no-ext-diff', '--no-textconv']

interface RunOpts {
  input?: string | Buffer
  allowFail?: boolean
  timeoutMs?: number // for commands that talk to a remote
}

const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null']
const NETWORK_TIMEOUT = 120_000

function env() {
  return {
    ...process.env,
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
    // File names are never patterns: "app/[id]/page.tsx" means exactly that file.
    GIT_LITERAL_PATHSPECS: '1',
    // A prompt for an SSH password has nowhere to appear: fail instead of hanging.
    GIT_SSH_COMMAND: process.env['GIT_SSH_COMMAND'] ?? 'ssh -o BatchMode=yes',
  }
}

function fail(args: string[], stderr: string, err: ExecFileException): Error {
  if (err.code === 'ENOENT') return new Error('Git is not installed (or not on the PATH)')
  if (err.killed || err.code === 'ETIMEDOUT') return new Error(`git ${args[0]} timed out`)
  return new Error(`git ${args[0]} failed: ${stderr.trim() || err.message}`)
}

function exec(
  cwd: string,
  args: string[],
  opts: RunOpts = {},
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'git',
      [...SAFE, ...args],
      { cwd, maxBuffer: MAX_BUFFER, env: env(), timeout: opts.timeoutMs },
      (err, stdout, stderr) => {
        if (err && !opts.allowFail) return reject(fail(args, stderr, err))
        resolve({ stdout, stderr })
      },
    )
    child.stdin?.on('error', () => {}) // git may exit before reading all input
    child.stdin?.end(opts.input)
  })
}

// Same, but the output stays raw bytes. Patches must: a file in Latin-1 or Shift-JIS is not UTF-8,
// and decoding it would silently replace its bytes.
function execBuf(cwd: string, args: string[], opts: RunOpts = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'git',
      [...SAFE, ...args],
      { cwd, maxBuffer: MAX_BUFFER, env: env(), encoding: 'buffer', timeout: opts.timeoutMs },
      (err, stdout, stderr) => {
        if (err) return reject(fail(args, stderr.toString('utf8'), err))
        resolve(stdout)
      },
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(opts.input)
  })
}

export async function run(cwd: string, args: string[], opts: RunOpts = {}): Promise<string> {
  return (await exec(cwd, args, opts)).stdout
}

async function ok(dir: string, args: string[]): Promise<boolean> {
  try {
    await run(dir, args)
    return true
  } catch {
    return false
  }
}

const hasCommits = (dir: string) => ok(dir, ['rev-parse', '--verify', '-q', 'HEAD'])
// No commits yet: compare against the empty tree (written once so git can find it).
const refOf = async (dir: string, base?: string) => {
  if (base) return base
  if (await hasCommits(dir)) return 'HEAD'
  return (await run(dir, ['hash-object', '-t', 'tree', '-w', '--stdin'], { input: '' })).trim()
}

function noDash(s: string, what: string): string {
  if (s.startsWith('-')) throw new Error(`Invalid ${what}`)
  return s
}

export async function isRepo(dir: string): Promise<boolean> {
  try {
    return (await run(dir, ['rev-parse', '--is-inside-work-tree'])).trim() === 'true'
  } catch (e) {
    // Only "this is not a repository" means no. A missing git or an ownership refusal must be seen.
    if (/not installed|dubious ownership|detected dubious/i.test((e as Error).message)) throw e
    return false
  }
}

export async function init(dir: string): Promise<void> {
  await run(dir, ['init'])
}

export async function toplevel(dir: string): Promise<string> {
  return (await run(dir, ['rev-parse', '--show-toplevel'])).trim()
}

export async function branch(dir: string): Promise<string> {
  const name = (
    await run(dir, ['symbolic-ref', '--short', '-q', 'HEAD'], { allowFail: true })
  ).trim()
  if (name) return name
  const sha = (await run(dir, ['rev-parse', '--short', 'HEAD'], { allowFail: true })).trim()
  return sha ? `(detached ${sha})` : 'HEAD'
}

export async function headCommit(dir: string): Promise<string> {
  const sha = (await run(dir, ['rev-parse', '--verify', '-q', 'HEAD'], { allowFail: true })).trim()
  if (!sha)
    throw new Error('This repository has no commits yet. Make a first commit and try again.')
  return sha
}

export async function isDirty(dir: string): Promise<boolean> {
  return (await run(dir, ['status', '--porcelain'])).trim() !== ''
}

// ---- status ----

function letter(c: string | undefined): FileStatus {
  if (c === 'A' || c === 'C') return 'A'
  if (c === 'D') return 'D'
  if (c === 'R') return 'R'
  return 'M'
}

function parseNumstat(out: string): Map<string, [number | null, number | null]> {
  const map = new Map<string, [number | null, number | null]>()
  const t = out.split('\0')
  for (let i = 0; i < t.length; i++) {
    const m = /^(-|\d+)\t(-|\d+)\t(.*)$/s.exec(t[i] ?? '')
    if (!m) continue
    const counts: [number | null, number | null] = [
      m[1] === '-' ? null : +m[1]!,
      m[2] === '-' ? null : +m[2]!,
    ]
    if (m[3] === '') {
      map.set(t[i + 2] ?? '', counts) // rename: old and new path follow
      i += 2
    } else map.set(m[3]!, counts)
  }
  return map
}

async function inspect(
  abs: string,
): Promise<{ size: number; binary: boolean; lines: number } | null> {
  const st = await lstat(abs).catch(() => null)
  if (!st) return null
  if (!st.isFile()) return { size: 0, binary: false, lines: 0 }
  if (st.size > FILE_LIMIT) return { size: st.size, binary: false, lines: 0 }
  const buf = await readFile(abs)
  const binary = buf.subarray(0, 8000).includes(0)
  let lines = 0
  for (let i = buf.indexOf(10); i !== -1; i = buf.indexOf(10, i + 1)) lines++
  if (buf.length > 0 && buf[buf.length - 1] !== 10) lines++
  return { size: st.size, binary, lines }
}

async function listHead(dir: string): Promise<ChangedFile[]> {
  const t = (await run(dir, ['status', '--porcelain=v2', '-z', '--untracked-files=all'])).split(
    '\0',
  )
  const files: ChangedFile[] = []
  for (let i = 0; i < t.length; i++) {
    const rec = t[i] ?? ''
    const none = { added: 0, removed: 0 }
    if (rec.startsWith('? ')) {
      files.push({
        path: rec.slice(2),
        status: '?',
        staged: false,
        unstaged: true,
        added: 0,
        removed: 0,
      })
    } else if (rec.startsWith('1 ') || rec.startsWith('2 ') || rec.startsWith('u ')) {
      const f = rec.split(' ')
      const xy = f[1] ?? '..'
      const kind = rec[0]
      const path = f.slice(kind === '1' ? 8 : kind === '2' ? 9 : 10).join(' ')
      const file: ChangedFile = {
        path,
        status:
          kind === 'u'
            ? 'U'
            : kind === '2'
              ? 'R'
              : xy.includes('D')
                ? 'D'
                : letter(xy[0] === 'A' ? 'A' : 'M'),
        staged: xy[0] !== '.' && kind !== 'u',
        unstaged: xy[1] !== '.' || kind === 'u',
        ...none,
      }
      if (kind === '2') file.oldPath = t[++i] ?? ''
      files.push(file)
    }
  }
  return files
}

async function listBase(dir: string, base: string): Promise<ChangedFile[]> {
  const t = (await run(dir, ['diff', '--name-status', '-z', '-M', ...NO_EXT, base])).split('\0')
  const files: ChangedFile[] = []
  for (let i = 0; i + 1 < t.length; i++) {
    const code = t[i]!
    const status = letter(code[0])
    const file: ChangedFile = {
      path: t[++i]!,
      status,
      staged: false,
      unstaged: true,
      added: 0,
      removed: 0,
    }
    if (code[0] === 'R' || code[0] === 'C') {
      file.oldPath = file.path
      file.path = t[++i]!
    }
    files.push(file)
  }
  const untracked = (await run(dir, ['ls-files', '--others', '--exclude-standard', '-z']))
    .split('\0')
    .filter(Boolean)
  for (const path of untracked)
    files.push({ path, status: '?', staged: false, unstaged: true, added: 0, removed: 0 })
  return files
}

export async function status(dir: string, base?: string): Promise<ChangedFile[]> {
  if (base) noDash(base, 'base')
  const files = base ? await listBase(dir, base) : await listHead(dir)
  const ref = await refOf(dir, base)
  const counts = parseNumstat(await run(dir, ['diff', '--numstat', '-z', '-M', ...NO_EXT, ref]))
  for (const f of files) {
    if (f.status === '?') {
      const info = await inspect(join(dir, f.path))
      const bin = !info || info.binary || info.size > FILE_LIMIT
      f.added = bin ? null : info.lines
      f.removed = bin ? null : 0
    } else {
      const c = counts.get(f.path)
      if (c) [f.added, f.removed] = c
    }
  }
  return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

export async function gitStatus(dir: string): Promise<GitStatus> {
  const [name, files] = await Promise.all([branch(dir), status(dir)])
  let ahead = 0
  let behind = 0
  let hasUpstream = false
  try {
    const [b, a] = (await run(dir, ['rev-list', '--left-right', '--count', '@{u}...HEAD']))
      .trim()
      .split(/\s+/)
    behind = Number(b)
    ahead = Number(a)
    hasUpstream = true
  } catch {
    // no upstream configured
  }
  return { branch: name, ahead, behind, hasUpstream, files }
}

// ---- diffs ----

async function untrackedPatch(dir: string, path: string): Promise<string> {
  // --no-index exits 1 when the files differ
  return run(dir, ['diff', '--no-index', ...NO_EXT, '--', '/dev/null', path], { allowFail: true })
}

export async function diffFile(dir: string, path: string, base?: string): Promise<FileDiff> {
  const empty = { path, patch: '', binary: false, tooLarge: false }
  const file = (await status(dir, base)).find((f) => f.path === path)
  if (!file) return empty
  const info = file.status === 'D' ? null : await inspect(join(dir, path))
  if (info && info.size > FILE_LIMIT) return { ...empty, tooLarge: true }
  if (file.added === null) return { ...empty, binary: true }
  const patch =
    file.status === '?'
      ? await untrackedPatch(dir, path)
      : await run(dir, [
          'diff',
          '-M',
          ...NO_EXT,
          await refOf(dir, base),
          '--',
          ...(file.oldPath ? [file.oldPath] : []),
          path,
        ])
  if (patch.length > PATCH_LIMIT) return { ...empty, tooLarge: true }
  return { ...empty, patch }
}

export async function fullDiff(dir: string, base?: string, maxBytes = 200_000): Promise<string> {
  const parts = [await run(dir, ['diff', '-M', ...NO_EXT, await refOf(dir, base)])]
  let size = parts[0]!.length
  for (const f of await status(dir, base)) {
    if (size > maxBytes) break
    if (f.status !== '?' || f.added === null) continue
    const p = await untrackedPatch(dir, f.path)
    parts.push(p)
    size += p.length
  }
  const all = parts.join('')
  return all.length <= maxBytes
    ? all
    : `${all.slice(0, maxBytes)}\n[... diff truncated at ${maxBytes} characters ...]\n`
}

export async function show(dir: string, rev: string, path: string): Promise<string> {
  noDash(rev, 'revision')
  return run(dir, ['show', `${rev}:${path}`], { allowFail: true })
}

// ---- writes ----

// Paths travel on stdin, so a long list never meets the command-line size limit.
const PATHS = ['--pathspec-from-file=-', '--pathspec-file-nul']
const nul = (paths: string[]) => paths.join('\0') + '\0'

export async function setStaged(dir: string, stage: string[], unstage: string[]): Promise<void> {
  if (unstage.length) {
    const input = nul(unstage)
    if (await hasCommits(dir)) await run(dir, ['restore', '--staged', ...PATHS], { input })
    else await run(dir, ['rm', '--cached', '-r', '-q', ...PATHS], { input })
  }
  if (stage.length) await run(dir, ['add', ...PATHS], { input: nul(stage) })
}

export async function commit(dir: string, message: string): Promise<string> {
  if (!message.trim()) throw new Error('The commit message is empty')
  if (!(await run(dir, ['diff', '--cached', '--name-only'])).trim())
    throw new Error('Nothing is staged to commit')
  return run(dir, ['commit', '-F', '-'], { input: message })
}

async function both(dir: string, args: string[], opts: RunOpts = {}): Promise<string> {
  const { stdout, stderr } = await exec(dir, args, opts)
  return stdout + stderr
}

export const pull = (dir: string) =>
  both(dir, ['pull', '--ff-only'], { timeoutMs: NETWORK_TIMEOUT })

// Never forced: no force flag is ever built here.
export async function push(dir: string): Promise<string> {
  if (await ok(dir, ['rev-parse', '--abbrev-ref', '@{u}']))
    return both(dir, ['push'], { timeoutMs: NETWORK_TIMEOUT })
  const name = await branch(dir)
  if (name.startsWith('(')) throw new Error('Cannot push a detached HEAD')
  return both(dir, ['push', '-u', 'origin', name], { timeoutMs: NETWORK_TIMEOUT })
}

export async function listFiles(dir: string): Promise<string[]> {
  const out = await run(dir, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])
  return out.split('\0').filter(Boolean)
}

// ---- worktrees ----

export async function worktreeAdd(
  repo: string,
  path: string,
  name: string,
  commitSha: string,
): Promise<void> {
  if (existsSync(path)) return
  await run(repo, [
    ...NO_HOOKS, // a post-checkout hook of the repository must not run for a Leight worktree
    'worktree',
    'add',
    '-b',
    noDash(name, 'branch'),
    path,
    noDash(commitSha, 'commit'),
  ])
}

export async function worktreeRemove(repo: string, path: string, name: string): Promise<void> {
  if (!name.startsWith('leight/'))
    throw new Error('Refusing to delete a branch Leight did not create')
  // Failures are real: the caller must know when files are still there.
  if (existsSync(path)) await run(repo, ['worktree', 'remove', '--force', path])
  await run(repo, ['worktree', 'prune'], { allowFail: true })
  if (await ok(repo, ['show-ref', '--verify', '--quiet', `refs/heads/${name}`]))
    await run(repo, ['branch', '-D', name])
}

// Everything a worktree changed since base (new and deleted files included) as one patch, as bytes.
export async function patchOf(worktree: string, base: string): Promise<Buffer> {
  noDash(base, 'base')
  await run(worktree, ['add', '-A']) // only touches the worktree's own index
  return execBuf(worktree, ['diff', '--cached', '--binary', '--no-renames', ...NO_EXT, base])
}

type Applied = { ok: true } | { ok: false; conflict: string }

// Applies changes from one or more worktrees to the repo's working tree (nothing is committed).
// paths limits a worktree to some of its files. Everything is checked first; nothing is applied
// unless every patch applies cleanly, and a failure part-way is rolled back.
export async function applyMany(
  repo: string,
  base: string,
  parts: { worktree: string; paths?: string[] }[],
): Promise<Applied> {
  noDash(base, 'base')
  const dirty = new Set(
    (await status(repo)).flatMap((f) => [f.path, ...(f.oldPath ? [f.oldPath] : [])]),
  )
  const patches: Buffer[] = []
  for (const { worktree, paths } of parts) {
    await run(worktree, ['add', '-A']) // only touches the worktree's own index
    const only = paths ? ['--', ...paths] : []
    const patch = await execBuf(worktree, [
      'diff',
      '--cached',
      '--binary',
      '--no-renames',
      ...NO_EXT,
      base,
      ...only,
    ])
    if (!patch.length) continue
    const touched = (
      await run(worktree, ['diff', '--cached', '--name-only', '-z', '--no-renames', base, ...only])
    )
      .split('\0')
      .filter(Boolean)
    const clash = touched.filter((p) => dirty.has(p))
    if (clash.length) return { ok: false, conflict: `Uncommitted changes in: ${clash.join(', ')}` }
    patches.push(patch)
  }
  for (const patch of patches) {
    try {
      await run(repo, ['apply', '--check', '-'], { input: patch })
    } catch (e) {
      return { ok: false, conflict: (e as Error).message }
    }
  }
  const done: Buffer[] = []
  for (const patch of patches) {
    try {
      await run(repo, ['apply', '-'], { input: patch })
      done.push(patch)
    } catch (e) {
      for (const d of done.reverse())
        await run(repo, ['apply', '-R', '-'], { input: d }).catch(() => '')
      return { ok: false, conflict: (e as Error).message }
    }
  }
  return { ok: true }
}

export const applyWorktree = (repo: string, worktreePath: string, base: string): Promise<Applied> =>
  applyMany(repo, base, [{ worktree: worktreePath }])

// ---- branches ----
// Names are checked by git itself (also refuses a leading "-"); switching never uses --force,
// so changes that would be overwritten stop the switch with git's own message.
async function validName(dir: string, name: string): Promise<string> {
  const n = noDash(name.trim(), 'branch name')
  await run(dir, ['check-ref-format', '--branch', n]).catch(() => {
    throw new Error(`"${n}" is not a valid branch name`)
  })
  return n
}

export async function branches(dir: string): Promise<{ current: string; branches: string[] }> {
  const out = await run(dir, [
    'for-each-ref',
    '--sort=-committerdate',
    '--format=%(refname:short)',
    'refs/heads',
  ])
  return { current: await branch(dir), branches: out.split('\n').filter(Boolean) }
}

export async function switchBranch(dir: string, name: string): Promise<void> {
  const n = await validName(dir, name)
  if (!(await ok(dir, ['show-ref', '--verify', '--quiet', `refs/heads/${n}`])))
    throw new Error(`There is no branch "${n}"`)
  await both(dir, [...NO_HOOKS, 'switch', n])
}

export async function createBranch(dir: string, name: string): Promise<void> {
  const n = await validName(dir, name)
  if (await ok(dir, ['show-ref', '--verify', '--quiet', `refs/heads/${n}`]))
    throw new Error(`The branch "${n}" already exists`)
  await both(dir, [...NO_HOOKS, 'switch', '-c', n])
}
