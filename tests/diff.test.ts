import { describe, expect, it } from 'vitest'
import { parsePatch } from '../src/renderer/src/diff'

const patch = `diff --git a/a.ts b/a.ts
index 1..2 100644
--- a/a.ts
+++ b/a.ts
@@ -12,3 +12,4 @@ fn
 async function send(req) {
-  return post(req)
+  for (;;) {
+    return post(req)
 }
\\ No newline at end of file
`

describe('parsePatch', () => {
  it('drops headers and numbers lines', () => {
    const lines = parsePatch(patch)
    expect(lines.map((l) => l.kind)).toEqual(['hunk', 'ctx', 'del', 'add', 'add', 'ctx', 'meta'])
    expect(lines.map((l) => l.no)).toEqual([null, 12, 13, 13, 14, 15, null])
    expect(lines[2]!.text).toBe('  return post(req)')
  })
  it('returns nothing for an empty patch', () => {
    expect(parsePatch('')).toEqual([])
  })
  it('handles several hunks', () => {
    const l = parsePatch('@@ -1 +1 @@\n-a\n+b\n@@ -10,2 +10,2 @@\n x\n-y\n+z\n')
    expect(l.filter((x) => x.kind === 'hunk')).toHaveLength(2)
    expect(l.find((x) => x.text === 'z')!.no).toBe(11)
  })
})
