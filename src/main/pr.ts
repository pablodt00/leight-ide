import { execFile } from 'node:child_process'
import { parsePr, splitPrText, type PrInfo } from '../shared/pr'
import { isPrLink } from '../shared/prlink'

// Pull requests go through the GitHub CLI, which already holds the person's sign-in.
// Leight stores no token and never reads gh's files.
const FIELDS = 'number,url,title,isDraft,reviewDecision,statusCheckRollup,comments,reviews'

function gh(cwd: string, args: string[], input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      'gh',
      args,
      {
        cwd,
        maxBuffer: 16 * 1024 * 1024,
        timeout: 60_000,
        env: { ...process.env, GH_PROMPT_DISABLED: '1' },
      },
      (err, stdout, stderr) => {
        if (!err) return resolve(stdout)
        if ((err as NodeJS.ErrnoException).code === 'ENOENT')
          return reject(
            new Error('The GitHub CLI (gh) is not installed. Install it and run "gh auth login".'),
          )
        reject(new Error(stderr.trim() || err.message))
      },
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end(input)
  })
}

// null = this branch has no pull request yet.
export async function prStatus(dir: string): Promise<PrInfo | null> {
  let view: Record<string, unknown>
  try {
    view = JSON.parse(await gh(dir, ['pr', 'view', '--json', FIELDS]))
  } catch (e) {
    if (/no pull requests found/i.test((e as Error).message)) return null
    throw e
  }
  if (!isPrLink(String(view.url))) throw new Error('Unexpected answer from gh')
  // Comments on lines of code; if this call fails the rest still shows.
  const inline = await gh(dir, [
    'api',
    `repos/{owner}/{repo}/pulls/${Number(view.number)}/comments`,
  ])
    .then((o) => JSON.parse(o) as Record<string, unknown>[])
    .catch(() => [])
  return parsePr(view, inline)
}

export async function prCreate(dir: string, text: string): Promise<PrInfo> {
  const { title, body } = splitPrText(text)
  if (!title) throw new Error('Write or generate a description first. Its first line is the title.')
  await gh(dir, ['pr', 'create', '--title', title, '--body-file', '-'], body)
  const pr = await prStatus(dir)
  if (!pr) throw new Error('The pull request was created but could not be read back.')
  return pr
}
