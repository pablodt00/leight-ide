import { createHash, randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { lstat, mkdir, open, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, sep } from 'node:path'

type Kind = 'commit' | 'pr'
// project: the user's own per-project format, kept in Leight's config folder.
// repo: a file the repository ships (.leight/*.md, or its pull request template).
type Source = 'project' | 'repo' | 'global' | 'default'
const CAP = 64 * 1024

export function defaultFormat(kind: Kind): string {
  if (kind === 'pr') return '## What changed\n\n## Why\n\n## How it was tested\n'
  return 'Short subject in conventional style (feat: / fix: / docs: / refactor: / test: / chore:), 72 characters or less.\n\nOptional body: what changed and why, wrapped at 72 characters.\n'
}

// Reads a small regular file. A symlink is refused: a repository could point one at a private
// file (an SSH key) and have it read into a prompt.
async function readCapped(file: string, within?: string): Promise<string | null> {
  let fh
  try {
    const st = await lstat(file)
    if (!st.isFile()) return null
    // Also refuse a real file reached through a symlinked folder that leaves the repository.
    if (within) {
      const [real, root] = await Promise.all([realpath(file), realpath(within)])
      if (real !== root && !real.startsWith(root + sep)) return null
    }
    fh = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW)
    const buf = Buffer.alloc(CAP)
    const { bytesRead } = await fh.read(buf, 0, CAP, 0)
    return buf.subarray(0, bytesRead).toString('utf8')
  } catch {
    return null
  } finally {
    await fh?.close()
  }
}

// Per-project formats live next to Leight's other config, so nothing has to be ignored in the repo.
export const projectDir = (configDir: string, projectRoot: string) =>
  join(
    configDir,
    'projects',
    `${basename(projectRoot).replace(/[^\w.-]/g, '_')}-${createHash('sha1').update(projectRoot).digest('hex').slice(0, 10)}`,
  )

export function formatPath(
  kind: Kind,
  scope: 'global' | 'project',
  projectRoot: string,
  globalDir: string,
): string {
  return join(scope === 'project' ? projectDir(globalDir, projectRoot) : globalDir, `${kind}.md`)
}

// The pull request template a repository ships (GitHub's locations, any letter case).
async function repoPrTemplate(root: string): Promise<string | null> {
  for (const dir of ['.github', '', 'docs']) {
    const names = await readdir(join(root, dir)).catch(() => [] as string[])
    const hit = names.find((n) => n.toLowerCase() === 'pull_request_template.md')
    const text = hit ? await readCapped(join(root, dir, hit), root) : null
    if (text?.trim()) return text
  }
  return null
}

// Order: the user's own project format, what the repo ships, the user's global format, the default.
export async function loadFormat(
  kind: Kind,
  projectRoot: string,
  globalDir: string,
): Promise<{ text: string; source: Source }> {
  const mine = await readCapped(formatPath(kind, 'project', projectRoot, globalDir))
  if (mine?.trim()) return { text: mine, source: 'project' }
  const shared = await readCapped(join(projectRoot, '.leight', `${kind}.md`), projectRoot)
  if (shared?.trim()) return { text: shared, source: 'repo' }
  const template = kind === 'pr' ? await repoPrTemplate(projectRoot) : null
  if (template) return { text: template, source: 'repo' }
  const global = await readCapped(formatPath(kind, 'global', projectRoot, globalDir))
  if (global?.trim()) return { text: global, source: 'global' }
  return { text: defaultFormat(kind), source: 'default' }
}

export function renderFormat(text: string, vars: { branch: string }): string {
  return text.split('{branch}').join(vars.branch)
}

export async function saveFormat(
  kind: Kind,
  scope: 'global' | 'project',
  projectRoot: string,
  globalDir: string,
  text: string,
): Promise<void> {
  const file = formatPath(kind, scope, projectRoot, globalDir)
  await mkdir(dirname(file), { recursive: true })
  const tmp = join(dirname(file), `.${kind}.md.${randomUUID()}.tmp`) // never shared by two saves
  try {
    await writeFile(tmp, text)
    await rename(tmp, file)
  } catch (e) {
    await rm(tmp, { force: true })
    throw e
  }
}

// What the editor shows for a scope: its own file, else what would be used today.
export async function formatForEditing(
  kind: Kind,
  scope: 'global' | 'project',
  projectRoot: string,
  globalDir: string,
): Promise<string> {
  const own = await readCapped(formatPath(kind, scope, projectRoot, globalDir))
  if (own !== null) return own
  return scope === 'project'
    ? (await loadFormat(kind, projectRoot, globalDir)).text
    : defaultFormat(kind)
}
