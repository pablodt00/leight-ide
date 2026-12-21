// The pull request of the current branch, as read from the GitHub CLI (`gh`). Parsing and the
// prompts typed to the agent live here, with no Node or DOM, so both sides and the tests share them.

export interface PrCheck {
  name: string
  state: 'pass' | 'fail' | 'pending'
}
export interface PrComment {
  author: string
  body: string
  path?: string
  line?: number
}
export interface PrInfo {
  number: number
  url: string
  title: string
  isDraft: boolean
  review: string // reviewDecision: APPROVED, CHANGES_REQUESTED, REVIEW_REQUIRED or ''
  checks: PrCheck[]
  comments: PrComment[]
}

type J = Record<string, unknown>
const s = (v: unknown): string => (typeof v === 'string' ? v : '')
const arr = (v: unknown): J[] => (Array.isArray(v) ? (v as J[]) : [])
const login = (v: unknown): string => s((v as J | null)?.login) || 'someone'

// A check run (name, status, conclusion) or an old-style status (context, state).
function checkOf(c: J): PrCheck {
  const raw = (s(c.conclusion) || s(c.state) || s(c.status)).toUpperCase()
  const state = ['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(raw)
    ? 'pass'
    : ['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].includes(
          raw,
        )
      ? 'fail'
      : 'pending'
  return { name: s(c.name) || s(c.context) || 'check', state }
}

// view = `gh pr view --json ...`; inline = `gh api repos/{owner}/{repo}/pulls/N/comments`.
export function parsePr(view: J, inline: J[]): PrInfo {
  const talk = [...arr(view.comments), ...arr(view.reviews)].flatMap((c) =>
    s(c.body).trim() && s(c.state) !== 'APPROVED'
      ? [{ author: login(c.author), body: s(c.body).trim() }]
      : [],
  )
  const code = inline.map((c) => ({
    author: login(c.user),
    body: s(c.body).trim(),
    path: s(c.path) || undefined,
    line: typeof c.line === 'number' ? c.line : undefined,
  }))
  return {
    number: Number(view.number),
    url: s(view.url),
    title: s(view.title),
    isDraft: view.isDraft === true,
    review: s(view.reviewDecision),
    checks: arr(view.statusCheckRollup).map(checkOf),
    comments: [...talk, ...code],
  }
}

// First line is the title (a leading "#" is dropped), the rest is the body.
export function splitPrText(text: string): { title: string; body: string } {
  const [first = '', ...rest] = text.trim().split('\n')
  return { title: first.replace(/^#+\s*/, '').trim(), body: rest.join('\n').trim() }
}

// Prompts are typed into the agent's terminal, never submitted: the person reads them first.
export function failingChecksPrompt(pr: PrInfo): string | null {
  const bad = pr.checks.filter((c) => c.state === 'fail').map((c) => c.name)
  return bad.length
    ? `The checks on PR #${pr.number} fail: ${bad.join(', ')}. Run "gh pr checks ${pr.number}" and "gh run view --log-failed" to read the logs, then fix the cause and run the checks locally.`
    : null
}

export function commentsPrompt(pr: PrInfo): string | null {
  if (!pr.comments.length) return null
  const list = pr.comments
    .map((c) => {
      const at = c.path ? ` on ${c.path}${c.line ? `:${c.line}` : ''}` : ''
      return `- ${c.author}${at}: ${c.body.replace(/\s+/g, ' ').slice(0, 500)}`
    })
    .join(' ')
  return `Address these review comments on PR #${pr.number}, changing code only where the comment is right: ${list}`
}
