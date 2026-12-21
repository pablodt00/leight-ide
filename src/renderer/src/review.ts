import type { Finding } from '../../shared/api'

export interface FindingItem {
  id: number
  f: Finding
  sentAt: number | null
  dismissed: boolean
  fresh: boolean // arrived in the latest run
}

// One line, framed as a suggestion: this is typed into Claude's terminal, so no newlines or control characters.
export function suggestionText(f: Finding): string {
  const where = f.file ? (f.line !== null ? `${f.file}:${f.line}` : f.file) : ''
  const loc = [f.severity, where || (f.line !== null ? `line ${f.line}` : '')]
    .filter(Boolean)
    .join(' ')
  // eslint-disable-next-line no-control-regex
  const one = (s: string) => s.replace(/[\x00-\x1f\x7f\s]+/g, ' ').trim()
  return `A second reviewer noted something you may want to weigh. Use your judgment, and disagree if you think it is wrong. [${one(loc)}] ${one(f.text)}`
}

const same = (a: Finding, b: Finding) =>
  a.file === b.file && a.line === b.line && a.text.trim() === b.text.trim()

// Old items keep their state; findings not seen before are added and marked new.
export function mergeFindings(old: FindingItem[], incoming: Finding[]): FindingItem[] {
  let id = old.reduce((m, x) => Math.max(m, x.id), 0)
  const kept = old.map((x) => ({ ...x, fresh: false }))
  const added: FindingItem[] = []
  for (const f of incoming) {
    if (kept.some((x) => same(x.f, f)) || added.some((x) => same(x.f, f))) continue
    added.push({ id: ++id, f, sentAt: null, dismissed: false, fresh: true })
  }
  return [...kept, ...added]
}

// A comment a person wrote on one line of a diff.
export interface Note {
  file: string
  line: number // new line number, or old one when `removed`
  removed: boolean
  code: string
  text: string
}

// All notes as one line (sendText types it without Enter, newlines would submit early).
export function reviewNotesText(notes: Note[]): string {
  const one = (s: string, max = 1000) =>
    s
      // eslint-disable-next-line no-control-regex
      .replace(/[\x00-\x1f\x7f\s]+/g, ' ')
      .trim()
      .slice(0, max)
  const parts = notes.map(
    (n, i) =>
      `${i + 1}) ${one(n.file)}:${n.line}${n.removed ? ' (removed line)' : ''} \`${one(n.code, 120)}\` - ${one(n.text)}`,
  )
  return `I reviewed your changes and have ${notes.length} comment${notes.length === 1 ? '' : 's'}. Please address each: ${parts.join(' ')}`
}
