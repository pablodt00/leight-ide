import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { SavedSession, Settings } from '../shared/api'

export const configDir = () =>
  join(process.env['XDG_CONFIG_HOME'] || join(homedir(), '.config'), 'leight')
export const dataDir = () =>
  join(process.env['XDG_DATA_HOME'] || join(homedir(), '.local/share'), 'leight')

export async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await readFile(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

// Temp file + rename so a crash never leaves half a file. Mode 0600: titles and paths are private.
export async function writeJsonAtomic(file: string, data: unknown): Promise<void> {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  const tmp = `${file}.${randomUUID()}.tmp` // unique: two writes never share a temp file
  try {
    await writeFile(tmp, JSON.stringify(data, null, 2), { mode: 0o600 })
    await rename(tmp, file)
  } catch (e) {
    await rm(tmp, { force: true })
    throw e
  }
}

export const cleanTheme = (v: unknown): Settings['theme'] =>
  v === 'light' || v === 'dark' ? v : 'system'

// A model value ends up as a CLI argument: refuse anything that could read as a flag.
const MODEL = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]{0,63}$/
export function cleanSettings(s: Settings): Settings {
  const polish = s?.polish === 'off' ? 'off' : 'auto'
  const theme = cleanTheme(s?.theme)
  const ok = (v: unknown) => typeof v === 'string' && (v === '' || MODEL.test(v))
  if (!ok(s?.duelModel) || !ok(s?.reviewModel))
    throw new Error('Model names use letters, digits and . _ : - only')
  return {
    duelModel: s.duelModel,
    reviewModel: s.reviewModel,
    polish,
    theme,
    notify: s?.notify !== false,
  }
}

const settingsFile = (dir = configDir()) => join(dir, 'settings.json')
const sessionsFile = (dir = configDir()) => join(dir, 'sessions.json')

export async function getSettings(dir?: string): Promise<Settings> {
  const s = await readJson<Partial<Settings>>(settingsFile(dir), {})
  return {
    duelModel: s.duelModel ?? '',
    reviewModel: s.reviewModel ?? '',
    polish: s.polish === 'off' ? 'off' : 'auto',
    theme: cleanTheme(s.theme),
    notify: s.notify !== false, // on unless turned off
  }
}
export const setSettings = (s: Settings, dir?: string) =>
  writeJsonAtomic(settingsFile(dir), cleanSettings(s))

// A damaged sessions.json is moved aside, not overwritten by the next save, so nothing is lost.
export async function getSaved(dir?: string): Promise<SavedSession[]> {
  const file = sessionsFile(dir)
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw e
  }
  try {
    const v: unknown = JSON.parse(text)
    if (Array.isArray(v)) return v as SavedSession[]
  } catch {
    /* fall through */
  }
  await rename(file, `${file}.broken-${Date.now()}`)
  return []
}

// Read-modify-write, one at a time: two saves at once would otherwise drop one of them.
let queue: Promise<unknown> = Promise.resolve()
function serial(f: () => Promise<void>): Promise<void> {
  const p = queue.then(f, f)
  queue = p.catch(() => undefined)
  return p
}
export const putSaved = (s: SavedSession, dir?: string) =>
  serial(async () => {
    const all = (await getSaved(dir)).filter((x) => x.id !== s.id)
    await writeJsonAtomic(sessionsFile(dir), [s, ...all])
  })
export const removeSaved = (id: string, dir?: string) =>
  serial(async () => {
    const all = await getSaved(dir)
    await writeJsonAtomic(
      sessionsFile(dir),
      all.filter((x) => x.id !== id),
    )
  })

// ---- skills started with a session ----
const SKILL = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,80}$/
export function cleanSkills(v: unknown): string[] {
  if (!Array.isArray(v) || v.length > 30) throw new Error('Invalid argument')
  const out = [...new Set(v)]
  if (!out.every((x) => typeof x === 'string' && SKILL.test(x)))
    throw new Error('Invalid skill name')
  return out as string[]
}
const skillFile = (dir: string) => join(dir, 'skills.json')

export async function getSkillDefaults(globalDir: string, projectDir: string) {
  const read = async (dir: string) => {
    const v = await readJson<unknown>(skillFile(dir), null)
    try {
      return v === null ? null : cleanSkills(v)
    } catch {
      return null
    }
  }
  return { global: (await read(globalDir)) ?? [], project: await read(projectDir) }
}

export async function setSkillDefaults(dir: string, names: string[] | null): Promise<void> {
  if (names === null) return void (await rm(skillFile(dir), { force: true }))
  await writeJsonAtomic(skillFile(dir), cleanSkills(names))
}

// Skills added to every new session, on top of the ones picked for it. Global first, then the project's.
const alwaysFile = (dir: string) => join(dir, 'always-skills.json')

export async function getAlwaysSkills(dir: string): Promise<string[]> {
  try {
    return cleanSkills(await readJson<unknown>(alwaysFile(dir), []))
  } catch {
    return []
  }
}

export async function setAlwaysSkills(dir: string, names: string[]): Promise<void> {
  const clean = cleanSkills(names)
  if (!clean.length) return void (await rm(alwaysFile(dir), { force: true }))
  await writeJsonAtomic(alwaysFile(dir), clean)
}

export async function combinedAlwaysSkills(
  globalDir: string,
  projectDir: string,
): Promise<string[]> {
  return [
    ...new Set([...(await getAlwaysSkills(globalDir)), ...(await getAlwaysSkills(projectDir))]),
  ]
}

// ---- session templates: named prompts that pre-fill New session ----
export interface PromptTemplate {
  name: string
  prompt: string
}
const TEMPLATE_PROMPT_MAX = 8000
const templatesFile = (dir: string) => join(dir, 'templates.json')

export function cleanTemplates(v: unknown): PromptTemplate[] {
  if (!Array.isArray(v) || v.length > 50) throw new Error('Invalid argument')
  return v.map((x) => {
    const name = typeof x?.name === 'string' ? x.name.trim() : ''
    const prompt = typeof x?.prompt === 'string' ? x.prompt.trim() : ''
    if (!name || name.length > 60)
      throw new Error('Give each template a name of up to 60 characters')
    if (!prompt || prompt.length > TEMPLATE_PROMPT_MAX)
      throw new Error(`Keep each template under ${TEMPLATE_PROMPT_MAX} characters`)
    return { name, prompt }
  })
}

export async function getTemplates(dir: string): Promise<PromptTemplate[]> {
  try {
    return cleanTemplates(await readJson<unknown>(templatesFile(dir), []))
  } catch {
    return []
  }
}

export async function setTemplates(dir: string, list: unknown): Promise<void> {
  const clean = cleanTemplates(list)
  if (!clean.length) return void (await rm(templatesFile(dir), { force: true }))
  await writeJsonAtomic(templatesFile(dir), clean)
}

// ---- standing instructions: text added to every session's system prompt ----
const INSTR_MAX = 8000
const instrFile = (dir: string) => join(dir, 'instructions.md')

export async function getInstructions(dir: string): Promise<string> {
  try {
    return (await readFile(instrFile(dir), 'utf8')).slice(0, INSTR_MAX)
  } catch {
    return ''
  }
}

export async function setInstructions(dir: string, text: string): Promise<void> {
  if (typeof text !== 'string' || text.length > INSTR_MAX)
    throw new Error(`Keep it under ${INSTR_MAX} characters`)
  if (!text.trim()) return void (await rm(instrFile(dir), { force: true }))
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const tmp = `${instrFile(dir)}.${randomUUID()}.tmp` // two saves at once never share a temp file
  try {
    await writeFile(tmp, text, { mode: 0o600 })
    await rename(tmp, instrFile(dir))
  } catch (e) {
    await rm(tmp, { force: true })
    throw e
  }
}

// Yours first, then the project's, as one block for --append-system-prompt.
export async function combinedInstructions(globalDir: string, projectDir: string): Promise<string> {
  const parts = [await getInstructions(globalDir), await getInstructions(projectDir)]
  return parts
    .map((t) => t.trim())
    .filter(Boolean)
    .join('\n\n')
}
