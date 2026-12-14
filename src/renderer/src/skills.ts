// Pure helpers for the "Start with" skill picker.
export const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,80}$/

export const isValidSkill = (name: string): boolean => SKILL_NAME.test(name)

export const toggleSkill = (list: string[], name: string): string[] =>
  list.includes(name) ? list.filter((x) => x !== name) : [...list, name]

// dir -1 moves left (earlier), +1 right; out-of-range moves return the list unchanged.
export function moveSkill(list: string[], i: number, dir: -1 | 1): string[] {
  const j = i + dir
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return list
  const out = [...list]
  ;[out[i], out[j]] = [out[j]!, out[i]!]
  return out
}

export const filterSkills = (all: string[], q: string): string[] => {
  const t = q.trim().toLowerCase()
  return t ? all.filter((n) => n.toLowerCase().includes(t)) : all
}

// "ponytail:ponytail" -> prefix "ponytail:", name "ponytail"; no colon -> empty prefix.
export function splitSkill(name: string): { prefix: string; name: string } {
  const i = name.indexOf(':')
  return i < 0 ? { prefix: '', name } : { prefix: name.slice(0, i + 1), name: name.slice(i + 1) }
}
