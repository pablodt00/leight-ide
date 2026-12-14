// Panel sizes and collapsed state. Widths live in CSS variables (written during a drag, no re-render);
// only the collapsed flags go through the store.
export type PanelId = 'rail' | 'aside' | 'tree' | 'commit'
export interface PanelSpec {
  def: number
  min: number
  max: number
}
export const PANELS: Record<PanelId, PanelSpec> = {
  rail: { def: 240, min: 180, max: 420 },
  aside: { def: 420, min: 260, max: 900 },
  tree: { def: 240, min: 140, max: 520 },
  commit: { def: 340, min: 260, max: 700 },
}
export const STEP = 16
const KEY = 'leight.panels'

export const clampWidth = (w: number, spec: PanelSpec): number =>
  Math.round(Math.min(spec.max, Math.max(spec.min, Number.isFinite(w) ? w : spec.def)))

// New width for a key press on a splitter, or null when the key does nothing.
// dir is +1 when dragging right grows the panel (panel on the left of the handle), -1 otherwise.
export function keyWidth(key: string, w: number, spec: PanelSpec, dir: 1 | -1): number | null {
  if (key === 'Home') return spec.min
  if (key === 'End') return spec.max
  if (key === 'ArrowRight') return clampWidth(w + STEP * dir, spec)
  if (key === 'ArrowLeft') return clampWidth(w - STEP * dir, spec)
  return null
}

export interface Saved {
  widths: Partial<Record<PanelId, number>>
  collapsed: Partial<Record<PanelId, boolean>>
}

export function load(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>
    return { widths: v.widths ?? {}, collapsed: v.collapsed ?? {} }
  } catch {
    return { widths: {}, collapsed: {} }
  }
}
export function save(s: Saved): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* storage unavailable: sizes just do not persist */
  }
}

const current: Partial<Record<PanelId, number>> = {}
export const widthOf = (id: PanelId): number => current[id] ?? PANELS[id].def

export function setWidth(id: PanelId, w: number, persist: boolean): number {
  const v = clampWidth(w, PANELS[id])
  current[id] = v
  document.documentElement.style.setProperty(`--w-${id}`, `${v}px`)
  if (persist) {
    const s = load()
    s.widths[id] = v
    save(s)
  }
  return v
}
export function resetWidth(id: PanelId): void {
  delete current[id]
  document.documentElement.style.removeProperty(`--w-${id}`)
  const s = load()
  delete s.widths[id]
  save(s)
}
export function applySaved(): Saved {
  const s = load()
  for (const id of Object.keys(PANELS) as PanelId[]) {
    const w = s.widths[id]
    if (typeof w === 'number') setWidth(id, w, false)
  }
  return s
}

export function setCollapsed(id: PanelId, v: boolean): void {
  const s = load()
  s.collapsed[id] = v
  save(s)
}
