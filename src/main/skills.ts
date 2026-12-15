import { mkdtemp, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as claude from './agents/claude'

let neutral: Promise<string> | null = null
let cache: string[] | null = null
let pending: Promise<string[] | null> | null = null // one listing at a time

// Built-in controls and MCP prompts are not things to start a session with.
const noise = (n: string) => n.startsWith('mcp__') || n.startsWith('__')

// Names only: nothing from the repository is read or run.
async function projectSkills(root: string): Promise<string[]> {
  const names: string[] = []
  for (const e of await readdir(join(root, '.claude/skills'), { withFileTypes: true }).catch(
    () => [],
  ))
    if (e.isDirectory()) names.push(e.name)
  for (const e of await readdir(join(root, '.claude/commands'), { withFileTypes: true }).catch(
    () => [],
  ))
    if (e.isFile() && e.name.endsWith('.md')) names.push(e.name.slice(0, -3))
  return names
}

// An empty folder to run Claude in when no repository's own settings or hooks should apply.
export async function neutralDir(): Promise<string> {
  neutral ??= mkdtemp(join(tmpdir(), `leight-neutral-${process.pid}-`))
  return neutral
}

export async function listAll(projectRoot: string | null, force: boolean): Promise<string[]> {
  if (!cache || force) {
    // If the CLI cannot list them (an old version, a policy), the project's own skills still show,
    // and the next open tries again.
    pending ??= claude
      .listSkills(await neutralDir())
      .catch(() => null)
      .finally(() => (pending = null))
    cache = await pending
  }
  const mine = projectRoot ? await projectSkills(projectRoot) : []
  return [...new Set([...(cache ?? []), ...mine])]
    .filter((n) => !noise(n))
    .sort((a, b) => a.localeCompare(b))
}
