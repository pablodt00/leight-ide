import { describe, expect, it } from 'vitest'
import { commentsPrompt, failingChecksPrompt, parsePr, splitPrText } from '../src/shared/pr'

const view = {
  number: 7,
  url: 'https://github.com/a/b/pull/7',
  title: 'T',
  isDraft: false,
  reviewDecision: 'CHANGES_REQUESTED',
  statusCheckRollup: [
    { name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS' },
    { name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' },
    { name: 'build', status: 'IN_PROGRESS', conclusion: '' },
    { context: 'ci/old', state: 'ERROR' },
  ],
  comments: [{ author: { login: 'ann' }, body: 'please rename' }],
  reviews: [
    { author: { login: 'bob' }, body: '', state: 'APPROVED' },
    { author: { login: 'cy' }, body: 'see inline', state: 'COMMENTED' },
  ],
}
const inline = [{ user: { login: 'dee' }, body: 'off by one', path: 'src/x.ts', line: 3 }]

describe('parsePr', () => {
  const pr = parsePr(view, inline)
  it('maps checks and old-style statuses', () => {
    expect(pr.checks.map((c) => c.state)).toEqual(['pass', 'fail', 'pending', 'fail'])
    expect(pr.checks[3]!.name).toBe('ci/old')
  })
  it('keeps real comments and skips empty approvals', () => {
    expect(pr.comments.map((c) => c.author)).toEqual(['ann', 'cy', 'dee'])
  })
  it('builds prompts only when there is something to send', () => {
    expect(failingChecksPrompt(pr)).toContain('test, ci/old')
    expect(commentsPrompt(pr)).toContain('dee on src/x.ts:3: off by one')
    const clean = parsePr({ ...view, statusCheckRollup: [], comments: [], reviews: [] }, [])
    expect(failingChecksPrompt(clean)).toBeNull()
    expect(commentsPrompt(clean)).toBeNull()
  })
})

describe('splitPrText', () => {
  it('uses the first line as title', () => {
    expect(splitPrText('# Add x\n\nBody\nmore')).toEqual({ title: 'Add x', body: 'Body\nmore' })
  })
})
