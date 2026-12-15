import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

// An app started from the desktop menu gets a bare PATH, without what ~/.profile or ~/.bashrc add
// (~/.local/bin, nvm, npm global bins). So `claude` is "not installed" there but works in a terminal.
// We ask the user's login shell for its PATH once at startup and add the usual install folders.

const MARK = '__LEIGHT_PATH__'

export function commonDirs(home = homedir()): string[] {
  return [
    join(home, '.local/bin'),
    join(home, '.claude/local'),
    join(home, '.npm-global/bin'),
    join(home, 'bin'),
    join(home, '.volta/bin'),
    join(home, '.bun/bin'),
    '/usr/local/bin',
  ]
}

// Order kept, duplicates and empty entries dropped. Earlier lists win.
export function mergePath(...lists: (string | undefined)[]): string {
  const dirs = lists.flatMap((l) => (l ?? '').split(delimiter)).filter(Boolean)
  return [...new Set(dirs)].join(delimiter)
}

// Runs `$SHELL -ilc` (interactive so ~/.bashrc and nvm load). Markers skip anything the rc files print.
export function loginShellPath(shell = process.env['SHELL'] || '/bin/bash'): Promise<string> {
  return new Promise((resolve) =>
    execFile(
      shell,
      ['-ilc', `printf '${MARK}%s${MARK}' "$PATH"`],
      { timeout: 3000, env: process.env },
      (err, out) => resolve(err ? '' : (out.split(MARK)[1] ?? '')),
    ),
  )
}

export async function fixPath(): Promise<void> {
  process.env['PATH'] = mergePath(
    await loginShellPath(),
    process.env['PATH'],
    commonDirs().join(delimiter),
  )
}
