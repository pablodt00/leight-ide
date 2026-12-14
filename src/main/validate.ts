import type { Finding } from '../shared/api'

// Everything that crosses the IPC boundary is checked here, in main, whatever the UI already did.

export const str = (v: unknown, max = 4096): string => {
  if (typeof v !== 'string' || v.length > max || v.includes('\0'))
    throw new Error('Invalid argument')
  return v
}

export const strs = (v: unknown, maxItems = 100_000): string[] => {
  if (!Array.isArray(v) || v.length > maxItems) throw new Error('Invalid argument')
  return v.map((x) => str(x))
}

// Relative pathspecs only: no absolute paths, no "..", no ":(magic)" prefixes.
export const pathspec = (p: string): string => {
  if (p.startsWith('/') || p.startsWith(':') || p.split('/').includes('..'))
    throw new Error('Invalid path')
  return p
}

// Text typed into a terminal for the user to read and submit: one line, no control characters
// (an escape sequence or a carriage return could press keys the user did not).
export const oneLine = (v: unknown, max = 20_000): string => {
  const t = str(v, max)
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0b-\x1f\x7f]/.test(t.replace(/[\r\n\t]+/g, ' ')))
    throw new Error('Invalid argument')
  return t.replace(/[\r\n\t]+/g, ' ')
}

export function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T {
  if (typeof v !== 'string' || !allowed.includes(v as T)) throw new Error('Invalid argument')
  return v as T
}

// Findings the user already saw come back from the renderer: keep only the fields we send on.
export const cleanFindings = (v: unknown): Finding[] =>
  (Array.isArray(v) ? v.slice(0, 50) : []).map((f) => ({
    severity: ['high', 'medium', 'low', 'check'].includes(f?.severity) ? f.severity : 'check',
    file: String(f?.file ?? '').slice(0, 300),
    line: Number.isInteger(f?.line) ? f.line : null,
    text: String(f?.text ?? '').slice(0, 600),
  }))
