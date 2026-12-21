export interface Template {
  name: string
  prompt: string
}

// Placeholders look like {{this}}; the user replaces each one before starting.
export const PLACEHOLDER = /\{\{[^{}\n]+\}\}/

export const BUILTIN_TEMPLATES: Template[] = [
  {
    name: 'Review PR',
    prompt:
      'Review pull request {{number}}. Read the diff, point out bugs, risky changes and missing tests, and suggest fixes. Do not change any files.',
  },
  {
    name: 'Fix CI',
    prompt:
      'The CI checks are failing on this branch. Find out why, fix the cause (do not skip or delete tests), and run the checks locally to confirm.',
  },
  {
    name: 'Fix a bug',
    prompt:
      'Fix this bug: {{what goes wrong}}. Find the root cause, fix it once, and add a test that would have caught it.',
  },
  {
    name: 'Add tests',
    prompt:
      'Add tests for {{file or feature}}. Cover the normal case and the edge cases, and do not change the code under test.',
  },
]

export const hasPlaceholder = (text: string) => PLACEHOLDER.test(text)

// Where the first placeholder sits, so it can be selected and typed over.
export function firstPlaceholder(text: string): [number, number] | null {
  const m = PLACEHOLDER.exec(text)
  return m ? [m.index, m.index + m[0].length] : null
}

// Built-ins first, then yours, then the project's. A later template with the same name wins.
export function mergeTemplates(...lists: Template[][]): Template[] {
  const byName = new Map<string, Template>()
  for (const l of lists) for (const t of l) byName.set(t.name, t)
  return [...byName.values()]
}
