import { mkdtempSync, watch, type FSWatcher } from 'node:fs'
import { readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Hooks and the status line drop small JSON files here; main reads them and deletes the events.
export function createSpool(
  onEvent: (e: Record<string, unknown>) => void,
  onStatus: (sessionId: string, s: Record<string, unknown>) => void,
) {
  const dir = mkdtempSync(join(tmpdir(), 'leight-')) // mode 0700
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
