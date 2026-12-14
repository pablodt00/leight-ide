export interface DiffLine {
  kind: 'hunk' | 'add' | 'del' | 'ctx' | 'meta'
  text: string
  no: number | null // new line number, or old line number for removed lines
}

// Parses a git unified diff into displayable lines. Header lines before the first hunk are dropped.
export function parsePatch(patch: string): DiffLine[] {
  const out: DiffLine[] = []
  let oldNo = 0
  let newNo = 0
  let inHunk = false
  for (const raw of patch.split('\n')) {
    const m = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw)
    if (m) {
      inHunk = true
      oldNo = Number(m[1])
      newNo = Number(m[2])
      out.push({ kind: 'hunk', text: raw, no: null })
    } else if (!inHunk) {
      continue
    } else if (raw.startsWith('+')) {
      out.push({ kind: 'add', text: raw.slice(1), no: newNo++ })
    } else if (raw.startsWith('-')) {
      out.push({ kind: 'del', text: raw.slice(1), no: oldNo++ })
    } else if (raw.startsWith('\\')) {
      out.push({ kind: 'meta', text: raw, no: null })
    } else if (raw.startsWith(' ')) {
      out.push({ kind: 'ctx', text: raw.slice(1), no: newNo++ })
      oldNo++
    }
    // anything else (a trailing empty string, a "diff --git" of the next file) is ignored
  }
  return out
}
