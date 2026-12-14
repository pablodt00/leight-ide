import { constants } from 'node:fs'
import { open, rename, rm, stat, writeFile } from 'node:fs/promises'
import { confine } from './paths'

export const MAX_FILE = 2_000_000
const utf8 = new TextDecoder('utf-8', { fatal: true })

export type ReadResult = { text: string; mtimeMs: number } | { binary: true } | { tooLarge: true }

// A file the editor can safely round-trip: regular, not huge, valid UTF-8 without NUL bytes.
// Anything else is "binary" here, because opening and saving it would change its bytes.
export async function readText(roots: string[], p: string): Promise<ReadResult> {
  const file = await confine(roots, p)
  const st = await stat(file)
  if (!st.isFile()) return { binary: true } // a pipe or device would block forever
  if (st.size > MAX_FILE) return { tooLarge: true }
  const fh = await open(file, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    const buf = await fh.readFile()
    if (buf.subarray(0, 8000).includes(0)) return { binary: true }
    try {
      return { text: utf8.decode(buf), mtimeMs: st.mtimeMs }
    } catch {
      return { binary: true }
    }
  } finally {
    await fh.close()
  }
}

export type WriteResult =
  { ok: true; mtimeMs: number } | { ok: false; conflict: true; diskText: string }

// Never overwrites a file that changed (or disappeared) on disk since it was loaded: the caller
// gets the disk's version back and decides. The write is atomic and leaves no temp file behind.
export async function writeText(
  roots: string[],
  p: string,
  text: string,
  expectedMtimeMs: number,
): Promise<WriteResult> {
  const file = await confine(roots, p)
  if (text.length > MAX_FILE) throw new Error('File too large to save here')
  const st = await stat(file).catch(() => null)
  if (st && st.mtimeMs !== expectedMtimeMs) {
    const disk = st.size <= MAX_FILE ? await readText(roots, p) : null
    return { ok: false, conflict: true, diskText: disk && 'text' in disk ? disk.text : '' }
  }
  // Gone from disk although the editor has it open: that is a conflict too, not a quiet re-create.
  if (!st && expectedMtimeMs > 0) return { ok: false, conflict: true, diskText: '' }
  const tmp = `${file}.leight-${process.pid}-${Date.now()}.tmp`
  try {
    await writeFile(tmp, text, { mode: st ? st.mode & 0o7777 : 0o644 })
    await rename(tmp, file)
  } catch (e) {
    await rm(tmp, { force: true })
    throw e
  }
  return { ok: true, mtimeMs: (await stat(file)).mtimeMs }
}
