import {
  chmodSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MAX_FILE, readText, writeText } from '../src/main/files'
import { put, tmp } from './helpers'

describe('readText', () => {
  const root = tmp()
  put(root, 'a.txt', 'héllo\n')
  put(root, 'nul.bin', Buffer.from([0x61, 0, 0x62]))
  put(root, 'latin1.txt', Buffer.from([0x63, 0xe9])) // not valid UTF-8
  put(root, 'big.txt', 'x'.repeat(MAX_FILE + 1))

  it('reads UTF-8 text with its mtime', async () => {
    const r = await readText([root], 'a.txt')
    expect(r).toEqual({ text: 'héllo\n', mtimeMs: statSync(join(root, 'a.txt')).mtimeMs })
  })

  it('calls NUL bytes, invalid UTF-8 and folders binary, and refuses huge files', async () => {
    expect(await readText([root], 'nul.bin')).toEqual({ binary: true })
    expect(await readText([root], 'latin1.txt')).toEqual({ binary: true })
    expect(await readText([root], '.')).toEqual({ binary: true })
    expect(await readText([root], 'big.txt')).toEqual({ tooLarge: true })
  })

  it('stays inside the project', async () => {
    await expect(readText([root], '../x')).rejects.toThrow('outside')
  })
})

describe('writeText', () => {
  it('saves when the file is unchanged on disk, keeping its mode and no temp file', async () => {
    const root = tmp()
    put(root, 'a.sh', 'one\n')
    const f = join(root, 'a.sh')
    chmodSync(f, 0o755)
    const r = await writeText([root], 'a.sh', 'two\n', statSync(f).mtimeMs)
    expect(r).toEqual({ ok: true, mtimeMs: statSync(f).mtimeMs })
    expect(readFileSync(f, 'utf8')).toBe('two\n')
    expect(statSync(f).mode & 0o777).toBe(0o755)
    expect(readdirSync(root)).toEqual(['a.sh'])
  })

  it('never overwrites a file changed on disk: returns the disk text instead', async () => {
    const root = tmp()
    put(root, 'a.txt', 'one\n')
    const f = join(root, 'a.txt')
    const loaded = statSync(f).mtimeMs
    writeFileSync(f, 'theirs\n')
    utimesSync(f, new Date(), new Date(loaded + 5000))
    const r = await writeText([root], 'a.txt', 'mine\n', loaded)
    expect(r).toEqual({ ok: false, conflict: true, diskText: 'theirs\n' })
    expect(readFileSync(f, 'utf8')).toBe('theirs\n')
  })

  it('treats a file deleted on disk as a conflict, and creates a new file when asked', async () => {
    const root = tmp()
    put(root, 'a.txt', 'one\n')
    const f = join(root, 'a.txt')
    const loaded = statSync(f).mtimeMs
    unlinkSync(f)
    expect(await writeText([root], 'a.txt', 'mine\n', loaded)).toEqual({
      ok: false,
      conflict: true,
      diskText: '',
    })
    expect(readdirSync(root)).toEqual([])
    const r = await writeText([root], 'new.txt', 'hi\n', 0)
    expect(r.ok).toBe(true)
    expect(readFileSync(join(root, 'new.txt'), 'utf8')).toBe('hi\n')
  })

  it('refuses paths outside the project and oversized text', async () => {
    const root = tmp()
    await expect(writeText([root], '../x', 'a', 0)).rejects.toThrow('outside')
    await expect(writeText([root], 'a', 'x'.repeat(MAX_FILE + 1), 0)).rejects.toThrow('too large')
  })
})
