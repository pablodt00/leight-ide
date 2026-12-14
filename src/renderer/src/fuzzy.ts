// Subsequence match with a score; null when the query does not match.
// `lower` / `lowerQuery` can be passed when the caller has them already (big lists).
export function fuzzyScore(
  query: string,
  text: string,
  lower = text.toLowerCase(),
  lowerQuery = query.toLowerCase(),
): number | null {
  const q = lowerQuery
  const t = lower
  if (!q) return 0
  let score = 0
  let ti = 0
  let prev = -2
  for (const ch of q) {
    const at = t.indexOf(ch, ti)
    if (at < 0) return null
    score += 1
    if (at === prev + 1) score += 3 // consecutive
    if (at === 0 || /[\s/_.\-:]/.test(t[at - 1]!)) score += 2 // start of a word
    prev = at
    ti = at + 1
  }
  return score - text.length * 0.01 // shorter texts win ties
}

export function fuzzyFilter<T>(items: T[], query: string, get: (item: T) => string): T[] {
  if (!query.trim()) return items
  return items
    .map((item) => ({ item, s: fuzzyScore(query.trim(), get(item)) }))
    .filter((x): x is { item: T; s: number } => x.s !== null)
    .sort((a, b) => b.s - a.s)
    .map((x) => x.item)
}

// The best `n` of a long list (a project's files). `lower` is the same list lowercased once.
export function fuzzyTop(items: string[], lower: string[], query: string, n: number): string[] {
  const q = query.trim()
  if (!q) return items.slice(0, n)
  const lq = q.toLowerCase()
  const hits: Array<{ i: number; s: number }> = []
  for (let i = 0; i < items.length; i++) {
    const s = fuzzyScore(q, items[i]!, lower[i], lq)
    if (s !== null) hits.push({ i, s })
  }
  return hits
    .sort((a, b) => b.s - a.s)
    .slice(0, n)
    .map((h) => items[h.i]!)
}
