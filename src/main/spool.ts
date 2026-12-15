import { mkdtempSync, watch, type FSWatcher } from 'node:fs'
import { readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Hooks and the status line drop small JSON files here; main reads them and deletes the events.
export function createSpool(
  onEvent: (e: Record<string, unknown>) => void,
  onStatus: (sessionId: string, s: Record<string, unknown>) => void,
) {
  const dir = mkdtempSync(join(tmpdir(), `leight-${process.pid}-`)) // mode 0700
  const w: FSWatcher = watch(dir, async (_t, name) => {
    if (!name || !name.endsWith('.json')) return
    const file = join(dir, name)
    try {
      const data = JSON.parse(await readFile(file, 'utf8')) as Record<string, unknown>
      if (name.startsWith('status-')) onStatus(name.slice(7, -5), data)
      else {
        await rm(file, { force: true })
        onEvent(data)
      }
    } catch {
      /* file vanished or half written: the rename makes the next event complete */
    }
  })
  return { dir, close: () => (w.close(), rm(dir, { recursive: true, force: true })) }
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM' // someone else's process
  }
}

// Temp folders carry the pid of the Leight that made them; a crash leaves them behind.
// Remove the ones whose process is gone.
export async function sweepStale(dir = tmpdir()): Promise<void> {
  for (const name of await readdir(dir).catch(() => [])) {
    const m = /^leight-(?:neutral-)?(\d+)-[A-Za-z0-9]{6}$/.exec(name)
    if (m && !alive(Number(m[1])))
      await rm(join(dir, name), { recursive: true, force: true }).catch(() => undefined)
  }
}
