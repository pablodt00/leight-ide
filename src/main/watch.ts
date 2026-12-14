import { relative } from 'node:path'
import chokidar from 'chokidar'

// shortcut: a fixed ignore list instead of .gitignore, so noisy build output never wakes the UI;
// git status still applies .gitignore. Upgrade if a project keeps large unignored generated folders.
const NOISE = /(^|\/)(\.git|node_modules|dist|out|build|\.next|target|__pycache__|\.venv)(\/|$)/

// roots: folders watched in full. files: single files watched on purpose (a repo's HEAD and index),
// which would otherwise be dropped as ".git" noise. Names are matched relative to their root, so a
// project that lives under a folder called "build" still works.
export function watchPaths(
  roots: string[],
  files: string[],
  onChange: () => void,
  ms = 250,
  maxWaitMs = 1000,
) {
  let timer: NodeJS.Timeout | undefined
  let first = 0
  const fire = () => {
    const now = Date.now()
    first ||= now
    clearTimeout(timer)
    // Trailing debounce, but never later than maxWaitMs after the first event of a burst.
    timer = setTimeout(
      () => {
        first = 0
        onChange()
      },
      Math.max(0, Math.min(ms, first + maxWaitMs - now)),
    )
  }
  const set = new Set(files)
  const noisy = (p: string) => {
    if (set.has(p)) return false
    const root = roots.find((r) => p === r || p.startsWith(r + '/'))
    return NOISE.test(root ? relative(root, p) : p)
  }
  const w = chokidar.watch([...roots, ...files], { ignoreInitial: true, ignored: noisy })
  w.on('all', fire)
  // inotify limits (ENOSPC, EMFILE) arrive as errors: without a listener they would crash the app.
  w.on('error', () => undefined)
  return {
    add: (p: string) => void w.add(p),
    unwatch: (p: string) => void w.unwatch(p),
    close: () => (clearTimeout(timer), w.close()),
  }
}
