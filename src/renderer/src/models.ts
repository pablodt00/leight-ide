// Model choices for the settings screen. Same rule main uses to validate a model id.
export const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]{0,63}$/
export const MODEL_PRESETS: Array<[value: string, name: string]> = [
  ['', 'Default model'],
  ['fable', 'Fable'],
  ['opus', 'Opus'],
  ['sonnet', 'Sonnet'],
  ['haiku', 'Haiku'],
]
export const isPreset = (v: string): boolean => MODEL_PRESETS.some(([p]) => p === v)
export const modelLabel = (v: string): string =>
  MODEL_PRESETS.find(([p]) => p === v.trim())?.[1] ?? v.trim()
export const validModel = (v: string): boolean => !v.trim() || MODEL_RE.test(v.trim())
