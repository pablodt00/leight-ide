import { execFile, spawn, type ChildProcess } from 'node:child_process'
import type { AgentState, Finding, LimitWindow, Limits, ReviewResult } from '../../shared/api'

// Everything here comes from docs/AGENTS-CLI.md. Change that file when you change a flag.

export interface LaunchSpec {
  file: string
  args: string[]
  env: Record<string, string>
}

const bin = () => process.env['LEIGHT_CLAUDE_BIN'] || 'claude'

let knownVersion: string | null = null

export function detect(): Promise<{ installed: boolean; version?: string }> {
  return new Promise((resolve) =>
    execFile(bin(), ['--version'], { timeout: 10_000 }, (err, out) => {
      knownVersion = err ? null : (/(\d+\.\d+\.\d+)/.exec(out)?.[1] ?? null)
      resolve(err ? { installed: false } : { installed: true, version: out.trim() })
    }),
  )
}

// The read-only headless runs rely on flags added in this release (--restricted, --permission-prompts).
export const HEADLESS_MIN = '2.1.259'

// true/false when both versions are known, null when we cannot tell (then we just try).
export function atLeast(version: string | null, min: string): boolean | null {
  const parse = (v: string) => v.split('.').map(Number)
  if (!version || !/^\d+\.\d+\.\d+/.test(version)) return null
  const a = parse(version)
  const b = parse(min)
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i]! > b[i]!
  return true
}

// Why headless features cannot run, or null. An unknown version is not a reason to refuse.
export function headlessProblem(version = knownVersion): string | null {
  return atLeast(version, HEADLESS_MIN) === false
    ? `This needs Claude Code ${HEADLESS_MIN} or newer (you have ${version}). Run "claude update" and try again.`
    : null
}

// Hooks receive the whole event, which for a tool call can be megabytes of file or command output.
// Only four small fields are kept, so that output is never written to disk or parsed here. The first
// occurrence of each key wins, which is the top-level one.
export const hookCmd = String.raw`f="$LEIGHT_SPOOL/$(date +%s%N)-$$"; grep -o '"\(session_id\|hook_event_name\|notification_type\|tool_name\)" *: *"[^"]*"' | awk -F'"' 'BEGIN{printf "{"} !s[$2]++ {printf "%s\"%s\":\"%s\"", (n++?",":""), $2, $4} END{print "}"}' > "$f.tmp" && mv "$f.tmp" "$f.json"`
// Each event spawns a shell inside the agent's process tree, so keep the list short:
// PreToolUse only for AskUserQuestion, not for every tool call.
const HOOKS: [string, string | undefined][] = [
  ['UserPromptSubmit', undefined],
  ['PostToolUse', undefined],
  ['PreToolUse', 'AskUserQuestion'],
  ['PermissionRequest', undefined],
  ['Notification', undefined],
  ['Stop', undefined],
]

// Passed with --settings so the user's own config files are never edited.
// The status line only copies its JSON to the spool; Leight reads the context figure from it.
export function launchSettings(sessionId: string) {
  const hooks = Object.fromEntries(
    HOOKS.map(([e, matcher]) => [
      e,
      [{ ...(matcher && { matcher }), hooks: [{ type: 'command', command: hookCmd }] }],
    ]),
  )
  const status = `cat > "$LEIGHT_SPOOL/status-${sessionId}.tmp" && mv "$LEIGHT_SPOOL/status-${sessionId}.tmp" "$LEIGHT_SPOOL/status-${sessionId}.json"`
  return { hooks, statusLine: { type: 'command', command: status } }
}

export function start(o: {
  id: string
  prompt: string
  spool: string
  model?: string
  addDirs?: string[] // extra folders Claude may read, e.g. the duel worktrees
  instructions?: string // standing instructions, added to the system prompt
}): LaunchSpec {
  return {
    file: bin(),
    // "--" keeps a prompt that starts with "-" from being read as a flag.
    args: [
      '--session-id',
      o.id,
      '--settings',
      JSON.stringify(launchSettings(o.id)),
      ...(o.model ? ['--model', o.model] : []),
      ...(o.addDirs?.length ? ['--add-dir', ...o.addDirs] : []),
      ...(o.instructions ? ['--append-system-prompt', o.instructions] : []),
      '--',
      o.prompt,
    ],
    env: { LEIGHT_SPOOL: o.spool },
  }
}

// From this release Claude records the system prompt on a conversation's first request and replays
// that record on resume, ignoring a new --append-system-prompt (checked by running it).
export const SNAPSHOT_MIN = '2.1.257'

// Resume with today's standing instructions, not the ones the session started with: snapshot off
// makes Claude build the system prompt again. Older releases have no snapshot and no such flag.
export function resume(
  o: { id: string; spool: string; instructions?: string },
  version = knownVersion,
): LaunchSpec {
  return {
    file: bin(),
    args: [
      '--resume',
      o.id,
      '--settings',
      JSON.stringify(launchSettings(o.id)),
      ...(atLeast(version, SNAPSHOT_MIN) ? ['--system-prompt-snapshot', 'off'] : []),
      ...(o.instructions ? ['--append-system-prompt', o.instructions] : []),
    ],
    env: { LEIGHT_SPOOL: o.spool },
  }
}

export const resumeCommand = (id: string) => `claude --resume ${id}`

interface HookEvent {
  hook_event_name?: string
  notification_type?: string
  tool_name?: string
}

// null means "this event does not change the state".
export function stateFromHook(e: HookEvent): AgentState | null {
  switch (e.hook_event_name) {
    case 'UserPromptSubmit':
    case 'PostToolUse':
      return 'working'
    case 'PreToolUse':
      // Unconfirmed: AskUserQuestion has no event of its own (docs/AGENTS-CLI.md §1).
      return 'waiting'
    case 'PermissionRequest':
      return 'waiting'
    case 'Notification':
      if (
        ['permission_prompt', 'elicitation_dialog', 'agent_needs_input'].includes(
          e.notification_type ?? '',
        )
      )
        return 'waiting'
      return e.notification_type === 'idle_prompt' ? 'idle' : null
    case 'Stop':
      return 'idle'
    default:
      return null
  }
}

// The figure Claude's own meter shows. Null when absent: never estimated.
export function contextFromStatus(s: {
  context_window?: { used_percentage?: number | null }
}): number | null {
  const p = s?.context_window?.used_percentage
  return typeof p === 'number' && Number.isFinite(p)
    ? Math.max(0, Math.min(100, Math.round(p)))
    : null
}

const pct = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : null

type RawWindow = { used_percentage?: unknown; resets_at?: unknown } | undefined
const windowOf = (w: RawWindow): LimitWindow | undefined => {
  const used = pct(w?.used_percentage)
  const at = w?.resets_at
  return used !== null && typeof at === 'number' && Number.isFinite(at)
    ? { used, resetsAt: at }
    : undefined
}

// Account-wide usage limits from the status line; null when it carries none (not a subscription).
export function limitsFromStatus(s: {
  rate_limits?: { five_hour?: RawWindow; seven_day?: RawWindow }
}): Limits | null {
  const fiveHour = windowOf(s?.rate_limits?.five_hour)
  const sevenDay = windowOf(s?.rate_limits?.seven_day)
  return fiveHour || sevenDay
    ? { ...(fiveHour && { fiveHour }), ...(sevenDay && { sevenDay }) }
    : null
}

// Claude's own running cost estimate for the session. Null when absent: never computed here.
export function costFromStatus(s: { cost?: { total_cost_usd?: unknown } }): number | null {
  const c = s?.cost?.total_cost_usd
  return typeof c === 'number' && Number.isFinite(c) && c >= 0 ? c : null
}

// The numbers behind the context percentage, for a tooltip.
export function tokensFromStatus(s: {
  context_window?: { total_input_tokens?: unknown; context_window_size?: unknown }
}): { used: number; size: number } | undefined {
  const used = s?.context_window?.total_input_tokens
  const size = s?.context_window?.context_window_size
  return typeof used === 'number' && typeof size === 'number' && size > 0
    ? { used, size }
    : undefined
}

// Read-only is enforced by the CLI: tools are removed, MCP is off, settings files are ignored.
export function headlessArgs(o: {
  tools: string
  model: string
  schema?: object
  restricted?: boolean
}): string[] {
  const args = [
    '-p',
    '--output-format',
    'json',
    '--no-session-persistence',
    '--tools',
    o.tools,
    '--disallowedTools',
    'mcp__*',
    '--strict-mcp-config',
    '--permission-mode',
    'dontAsk',
    '--permission-prompts',
    'none',
  ]
  // --restricted also hides the user's plugins and skills, so skill runs turn it off.
  if (o.restricted !== false) args.push('--restricted')
  if (o.model) args.push('--model', o.model)
  if (o.schema) args.push('--json-schema', JSON.stringify(o.schema))
  return args
}

export interface HeadlessResult {
  text: string
  structured: unknown
}

// The prompt goes through stdin: a diff can be bigger than one argument may be.
const running = new Set<ChildProcess>()

// Headless runs spend tokens: do not leave them behind when the app quits.
export function killHeadless(): void {
  for (const c of running) c.kill('SIGKILL')
  running.clear()
}

export function runHeadless(
  prompt: string,
  o: {
    cwd: string
    tools: string
    model: string
    schema?: object
    restricted?: boolean
    timeoutMs?: number
  },
): Promise<HeadlessResult> {
  const problem = headlessProblem()
  if (problem) return Promise.reject(new Error(problem))
  return new Promise((resolve, reject) => {
    const child = spawn(bin(), headlessArgs(o), { cwd: o.cwd, stdio: ['pipe', 'pipe', 'pipe'] })
    running.add(child)
    let out = ''
    let err = ''
    let timedOut = false
    const limit = o.timeoutMs ?? 3 * 60_000
    const timer = setTimeout(() => ((timedOut = true), child.kill('SIGKILL')), limit)
    const done = () => (clearTimeout(timer), running.delete(child))
    // Decode as one stream: a character split across two chunks must not turn into "\ufffd\ufffd".
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    // The CLI may exit (a rejected flag, no sign-in) before it reads the prompt: that is a failed run,
    // not a crash.
    child.stdin.on('error', () => undefined)
    child.on('error', (e) => (done(), reject(e)))
    child.on('close', (code) => {
      done()
      if (timedOut)
        return reject(
          new Error(`Claude took longer than ${Math.round(limit / 1000)} seconds and was stopped`),
        )
      let j: { result?: unknown; structured_output?: unknown; is_error?: boolean } | null = null
      try {
        j = JSON.parse(out)
      } catch {
        /* not JSON */
      }
      if (code !== 0 && !j)
        return reject(new Error(err.trim() || `claude exited with code ${code}`))
      if (j?.is_error) return reject(new Error(String(j.result ?? 'claude reported an error')))
      if (!j) return resolve({ text: out.trim(), structured: undefined })
      resolve({
        text: typeof j.result === 'string' ? j.result : '',
        structured: j.structured_output,
      })
    })
    child.stdin.end(prompt)
  })
}

export const FINDINGS_SCHEMA = {
  type: 'object',
  properties: {
    findings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          severity: { enum: ['high', 'medium', 'low', 'check'] },
          file: { type: 'string' },
          line: { type: ['integer', 'null'] },
          text: { type: 'string' },
        },
        required: ['severity', 'file', 'line', 'text'],
      },
    },
  },
  required: ['findings'],
}

export function parseFindings(r: HeadlessResult): ReviewResult {
  const pick = (v: unknown): Finding[] | null => {
    const list = (v as { findings?: unknown })?.findings
    if (!Array.isArray(list)) return null
    return list
      .filter((f) => f && typeof f.text === 'string')
      .map((f) => ({
        severity: ['high', 'medium', 'low', 'check'].includes(f.severity) ? f.severity : 'check',
        file: String(f.file ?? ''),
        line: Number.isInteger(f.line) ? f.line : null,
        text: f.text,
      }))
  }
  let findings = pick(r.structured)
  if (!findings) {
    try {
      findings = pick(JSON.parse(r.text.replace(/^```(?:json)?\s*|\s*```$/g, '')))
    } catch {
      findings = null
    }
  }
  return findings
    ? { findings, raw: r.text, parsed: true }
    : { findings: [], raw: r.text, parsed: false }
}

const SEVERITIES =
  'high (will break or be exploited), medium (wrong in a realistic case), low (minor but real), check (one specific fact you could not verify)'

// The default answer is "nothing found". Asking an AI to review makes it hunt; so the prompt asks for
// evidence and tells it that an empty list is normal, and it is told what the user already saw.
export function reviewPrompt(
  diff: string,
  o: { task?: string; previous?: Finding[] } = {},
): string {
  const seen = o.previous?.length
    ? `\nThe developer has already seen these findings. Do not report them again, in any wording:\n${o.previous.map((f) => `- ${f.file}${f.line ? `:${f.line}` : ''} ${f.text}`).join('\n')}\n`
    : ''
  return `You are a careful, skeptical senior reviewer of one code change. Most changes are fine, and an empty list is the correct and common answer. Do not look for something to say.${o.task ? `\n\nThe developer asked the coding agent to do this: ${o.task}` : ''}

Report a finding only if all of these are true:
- It is a defect in the changed code: a bug, a security hole, data loss, a broken edge case, or an error path that is not handled. You can name the exact line.
- You can state a concrete input or situation in which it fails, and what goes wrong. Read the surrounding code with your tools before deciding: if it is handled elsewhere, it is not a finding.
- It is not about style, naming, formatting, missing tests, missing comments or docs, a possible future requirement, or performance without evidence.

Return at most 5 findings, fewer when fewer qualify, most important first. Severity: ${SEVERITIES}. Use at most one "check". For each give the file path, the line number in the new file (or null), and two sentences at most: what fails, and when. Do not praise the code and do not restate the change. Do not modify files.
${seen}
THE CHANGE:
${diff}`
}

export const generatePrompt = (kind: 'commit' | 'pr', format: string, diff: string) =>
  `Write a ${kind === 'commit' ? 'git commit message' : 'pull request description'} for the change below. Follow this format exactly and output only the text, no code fences, no preface. Do not add any attribution, signature, emoji or "generated by" line.${kind === 'pr' ? ' If the format is a template with checklist items, keep every heading and item, fill in each section from the change, tick a box only when the change clearly satisfies it, and write "N/A" where a section does not apply. Keep comments in the template out of the answer.' : ''}\n\nFORMAT:\n${format}\n\nCHANGE:\n${diff}`

// Claude names the session itself after the first prompt and reports it on the status line.
export function titleFromStatus(s: { session_name?: unknown }): string | null {
  const t = typeof s?.session_name === 'string' ? s.session_name.trim().replace(/\s+/g, ' ') : ''
  return t ? t.slice(0, 80) : null
}

// Skills and commands the CLI knows. "/context" is answered locally, so the startup event comes back
// in under a second with no model call (a normal turn here can cost real money). It runs in an empty
// folder so a repository's own hooks never start; project skills are added by name in skills.ts.
export function listSkills(cwd: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      bin(),
      [
        '-p',
        '/context',
        '--output-format',
        'stream-json',
        '--verbose',
        '--no-session-persistence',
        '--tools',
        '',
      ],
      { cwd, stdio: ['ignore', 'pipe', 'pipe'] },
    )
    let out = ''
    child.stdout.setEncoding('utf8')
    const timer = setTimeout(() => child.kill('SIGKILL'), 30_000)
    child.stdout.on('data', (d) => (out += d))
    child.on('error', (e) => (clearTimeout(timer), reject(e)))
    child.on('close', () => {
      clearTimeout(timer)
      for (const line of out.split('\n')) {
        try {
          const j = JSON.parse(line) as {
            type?: string
            subtype?: string
            slash_commands?: unknown
          }
          if (j.type === 'system' && j.subtype === 'init' && Array.isArray(j.slash_commands))
            return resolve(j.slash_commands.filter((x): x is string => typeof x === 'string'))
        } catch {
          /* not a JSON line */
        }
      }
      reject(new Error('Could not read the skill list from claude'))
    })
  })
}

// The first skill runs as the command with the prompt as its input. The rest are named after the
// prompt: claude runs every leading /skill as its own command, each with the whole prompt again.
// The standing instructions also close the first prompt: Claude weighs a prompt more than its system prompt.
export const withInstructions = (prompt: string, instructions: string) =>
  instructions ? `${prompt}\n\n${instructions}` : prompt

export function withSkills(prompt: string, skills: string[]): string {
  const [first, ...rest] = skills
  if (!first) return prompt
  const also = rest.length ? `\n\nAlso use these skills: ${rest.map((s) => `/${s}`).join(' ')}` : ''
  return `/${first} ${prompt}${also}`
}

// Sent to a fresh session that combines the two results of an agent duel. Short on purpose: it is a
// command-line argument, so the changes are read by Claude itself from two patch files.
export const mergePrompt = (o: { task: string; base: string; a: string; b: string }) =>
  `Two coding agents solved the same task independently. Combine the best of both into the final change in this repository. This working tree is at commit ${o.base}, where both of them started.

The task they were given:
${o.task}

Each one's complete result is saved as a git patch against that commit (new and deleted files included):
- Agent A: ${o.a}
- Agent B: ${o.b}
Read both. Do not apply either one blindly.

Per file or per function, take the better approach, and use your own judgment where they disagree or both are wrong. Make the final changes here, then say briefly what you took from each side and why.`

// ---- polishing generated text with a humanizer skill ----
// Any installed skill whose name says "humanizer" will do ("humanizer:humanizer", "humanizer", ...).
export function findHumanizer(skills: string[]): string | null {
  return (
    skills.find((n) => /(^|:)humani[sz]er$/i.test(n)) ??
    skills.find((n) => /humani[sz]er/i.test(n)) ??
    null
  )
}

// The slash command is first so it runs as the skill; the rest is its input.
export const polishPrompt = (skill: string, kind: 'commit' | 'pr', text: string) =>
  `/${skill} Rewrite this ${kind === 'commit' ? 'git commit message' : 'pull request description'} so it reads like a person wrote it. Keep every fact. Keep the structure exactly: the same headings, checklist items and the subject line format. Add nothing. Return only the final text, with no preface and no code fences.\n\n${text}`

// A polish run can answer with a question or a complaint ("paste the text first") instead of a
// rewrite. A rewrite keeps the size and the headings of the original; anything else is rejected.
export function acceptPolish(original: string, polished: string): boolean {
  const heads = (t: string) => t.split('\n').filter((l) => /^#{1,6}\s/.test(l)).length
  return (
    polished.length > 0 &&
    polished.length >= original.length * 0.5 &&
    polished.length <= original.length * 2 &&
    heads(polished) === heads(original)
  )
}

// Attribution lines the agent likes to add. Only lines that say a tool made the change are removed,
// so a message that merely talks about Claude is left alone.
const MARKS = [
  /^\s*([^\w\s]+\s*)?(generated|created|written|made|authored|built)\s+(with|by|using)\s+\[?claude\b.*$/i,
  /^\s*co-?authored-?by\s*:.*\b(claude|anthropic)\b.*$/i,
  /^\s*generated-?by\s*:.*$/i,
]
export function stripAgentMarks(text: string): string {
  const kept = text.split('\n').filter((line) => !MARKS.some((re) => re.test(line)))
  return kept
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
