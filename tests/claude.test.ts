import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import * as claude from '../src/main/agents/claude'
import type { AgentState } from '../src/shared/api'
import { notifyText } from '../src/main/sessions'
import { listAll } from '../src/main/skills'
import {
  cleanSettings,
  cleanSkills,
  combinedInstructions,
  getSaved,
  getSettings,
  combinedAlwaysSkills,
  getAlwaysSkills,
  getSkillDefaults,
  setAlwaysSkills,
  putSaved,
  removeSaved,
  setInstructions,
  setSettings,
  setSkillDefaults,
} from '../src/main/store'

const fake = resolve('tests/fixtures/fake-claude.mjs')
afterEach(() => {
  delete process.env['LEIGHT_CLAUDE_BIN']
  delete process.env['FAKE_CLAUDE_MODE']
})

describe('hook state mapping', () => {
  const s = (hook_event_name: string, extra = {}) =>
    claude.stateFromHook({ hook_event_name, ...extra })
  it('maps the documented events', () => {
    expect(s('UserPromptSubmit')).toBe('working')
    expect(s('PostToolUse')).toBe('working')
    expect(s('PermissionRequest')).toBe('waiting')
    expect(s('Notification', { notification_type: 'permission_prompt' })).toBe('waiting')
    expect(s('Notification', { notification_type: 'idle_prompt' })).toBe('idle')
    expect(s('Notification', { notification_type: 'auth_success' })).toBeNull()
    expect(s('Stop')).toBe('idle')
    expect(s('SomethingNew')).toBeNull()
  })
})

describe('context', () => {
  it('uses the reported percentage and never guesses', () => {
    expect(claude.contextFromStatus({ context_window: { used_percentage: 38.4 } })).toBe(38)
    expect(claude.contextFromStatus({ context_window: { used_percentage: null } })).toBeNull()
    expect(claude.contextFromStatus({})).toBeNull()
    expect(claude.contextFromStatus({ context_window: { used_percentage: 140 } })).toBe(100)
  })
})

describe('session title', () => {
  it('takes the title Claude generated from the status line', () => {
    expect(claude.titleFromStatus({ session_name: '  Database   column renaming test ' })).toBe(
      'Database column renaming test',
    )
    expect(claude.titleFromStatus({ session_name: '' })).toBeNull()
    expect(claude.titleFromStatus({})).toBeNull()
    expect(claude.titleFromStatus({ session_name: 5 })).toBeNull()
    expect(claude.titleFromStatus({ session_name: 'x'.repeat(200) })).toHaveLength(80)
  })
})

describe('review prompt', () => {
  it('asks for evidence, says empty is normal, and lists what was already seen', () => {
    const p = claude.reviewPrompt('DIFF', {
      task: 'add retries',
      previous: [{ severity: 'high', file: 'a.ts', line: 3, text: 'dup charge' }],
    })
    expect(p).toContain('empty list is the correct and common answer')
    expect(p).toContain('add retries')
    expect(p).toContain('Do not report them again')
    expect(p).toContain('- a.ts:3 dup charge')
    expect(p).toContain('missing tests')
    expect(p.endsWith('DIFF')).toBe(true)
    expect(claude.reviewPrompt('D')).not.toContain('already seen')
  })
})

describe('skills', () => {
  it('lists what the CLI reports and puts chosen skills in front of the prompt', async () => {
    process.env['LEIGHT_CLAUDE_BIN'] = fake
    expect(await claude.listSkills(tmpdir())).toContain('ponytail:ponytail')
    expect(claude.withSkills('do it', ['a:b'])).toBe('/a:b do it')
    // Only the first leads: claude would run each leading /skill with the whole prompt again.
    expect(claude.withSkills('do it', ['a:b', 'c', 'd'])).toBe(
      '/a:b do it\n\nAlso use these skills: /c /d',
    )
    expect(claude.withSkills('do it', [])).toBe('do it')
  })
  it('merges project skills by name, drops noise, and validates saved names', async () => {
    process.env['LEIGHT_CLAUDE_BIN'] = fake
    const root = mkdtempSync(join(tmpdir(), 'leight-sk-'))
    mkdirSync(join(root, '.claude/skills/deploy-check'), { recursive: true })
    mkdirSync(join(root, '.claude/commands'), { recursive: true })
    writeFileSync(join(root, '.claude/commands/fix-ci.md'), 'x')
    const all = await listAll(root, true)
    expect(all).toEqual(expect.arrayContaining(['ponytail:ponytail', 'deploy-check', 'fix-ci']))
    expect(all.some((n) => n.startsWith('mcp__'))).toBe(false)
    expect(cleanSkills(['a', 'a', 'b:c'])).toEqual(['a', 'b:c'])
    expect(() => cleanSkills(['--dangerous'])).toThrow()
    expect(() => cleanSkills(['a b'])).toThrow()
    const d = mkdtempSync(join(tmpdir(), 'leight-sd-'))
    const p = join(d, 'p')
    expect(await getSkillDefaults(d, p)).toEqual({ global: [], project: null })
    await setSkillDefaults(d, ['x'])
    await setSkillDefaults(p, ['y'])
    expect(await getSkillDefaults(d, p)).toEqual({ global: ['x'], project: ['y'] })
    await setSkillDefaults(p, null)
    expect((await getSkillDefaults(d, p)).project).toBeNull()
    expect(await combinedAlwaysSkills(d, p)).toEqual([])
    await setAlwaysSkills(d, ['a', 'b'])
    await setAlwaysSkills(p, ['b', 'c'])
    expect(await combinedAlwaysSkills(d, p)).toEqual(['a', 'b', 'c'])
    await setAlwaysSkills(p, [])
    expect(await getAlwaysSkills(p)).toEqual([])
  })
})

describe('standing instructions', () => {
  it('close the first prompt, after the skills', () => {
    expect(claude.withInstructions('do it', 'No commits.')).toBe('do it\n\nNo commits.')
    expect(claude.withInstructions('do it', '')).toBe('do it')
    expect(claude.withInstructions(claude.withSkills('do it', ['a:b', 'c']), 'No commits.')).toBe(
      '/a:b do it\n\nAlso use these skills: /c\n\nNo commits.',
    )
  })
  it('go in the system prompt too, and are stored privately', async () => {
    const spec = claude.start({
      id: 'abc',
      prompt: 'do it',
      spool: '/x',
      instructions: 'Always use tabs.',
    })
    const i = spec.args.indexOf('--append-system-prompt')
    expect(spec.args[i + 1]).toBe('Always use tabs.')
    expect(i).toBeLessThan(spec.args.indexOf('--')) // never read as part of the prompt
    expect(claude.start({ id: 'a', prompt: 'p', spool: '/x' }).args).not.toContain(
      '--append-system-prompt',
    )
    const g = mkdtempSync(join(tmpdir(), 'leight-in-'))
    const p = join(g, 'proj')
    expect(await combinedInstructions(g, p)).toBe('')
    await setInstructions(g, 'Global rule.\n')
    await setInstructions(p, 'Project rule.')
    expect(await combinedInstructions(g, p)).toBe('Global rule.\n\nProject rule.')
    expect(statSync(join(g, 'instructions.md')).mode & 0o777).toBe(0o600)
    await setInstructions(p, '  ')
    expect(await combinedInstructions(g, p)).toBe('Global rule.')
    await expect(setInstructions(p, 'x'.repeat(9000))).rejects.toThrow('under')
  })
})

describe('polishing generated text', () => {
  it('finds a humanizer skill, with or without a plugin prefix', () => {
    expect(claude.findHumanizer(['a', 'humanizer:humanizer', 'b'])).toBe('humanizer:humanizer')
    expect(claude.findHumanizer(['x', 'humanizer'])).toBe('humanizer')
    expect(claude.findHumanizer(['my:text-humanizer-pro'])).toBe('my:text-humanizer-pro')
    expect(claude.findHumanizer(['ponytail:ponytail'])).toBeNull()
    const p = claude.polishPrompt('humanizer:humanizer', 'pr', 'BODY')
    expect(p.startsWith('/humanizer:humanizer ')).toBe(true)
    expect(p.endsWith('BODY')).toBe(true)
  })
  it('removes attribution lines and nothing else', () => {
    const marked = [
      'feat: add the Claude adapter',
      '',
      'Talks to Claude Code through its CLI.',
      '',
      '🤖 Generated with [Claude Code](https://claude.com/claude-code)',
      '',
      'Co-Authored-By: Claude Sonnet <noreply@anthropic.com>',
      'Generated by Claude',
      'Created with Claude Code',
    ].join('\n')
    expect(claude.stripAgentMarks(marked)).toBe(
      'feat: add the Claude adapter\n\nTalks to Claude Code through its CLI.',
    )
    expect(claude.stripAgentMarks('## Summary\n- [ ] tests\n')).toBe('## Summary\n- [ ] tests')
    expect(claude.stripAgentMarks('Co-authored-by: Ana <ana@example.com>')).toBe(
      'Co-authored-by: Ana <ana@example.com>',
    )
  })
  it('asks the model for no attribution in the first place', () => {
    expect(claude.generatePrompt('commit', 'F', 'D')).toContain('Do not add any attribution')
  })
  it('turns restriction off only when asked, for skill runs', () => {
    expect(claude.headlessArgs({ tools: '', model: '' })).toContain('--restricted')
    expect(claude.headlessArgs({ tools: '', model: '', restricted: false })).not.toContain(
      '--restricted',
    )
  })
})

describe('usage limits', () => {
  it('reads both windows from the status line and ignores bad data', () => {
    expect(
      claude.limitsFromStatus({
        rate_limits: {
          five_hour: { used_percentage: 3.4, resets_at: 1797301200 },
          seven_day: { used_percentage: 21, resets_at: 1797368400 },
        },
      }),
    ).toEqual({
      fiveHour: { used: 3, resetsAt: 1797301200 },
      sevenDay: { used: 21, resetsAt: 1797368400 },
    })
    expect(
      claude.limitsFromStatus({
        rate_limits: { five_hour: { used_percentage: 120, resets_at: 5 } },
      }),
    ).toEqual({ fiveHour: { used: 100, resetsAt: 5 } })
    expect(claude.limitsFromStatus({})).toBeNull()
    expect(
      claude.limitsFromStatus({ rate_limits: { five_hour: { used_percentage: 'x' } } }),
    ).toBeNull()
    expect(
      claude.tokensFromStatus({
        context_window: { total_input_tokens: 10, context_window_size: 100 },
      }),
    ).toEqual({ used: 10, size: 100 })
    expect(claude.tokensFromStatus({ context_window: { context_window_size: 0 } })).toBeUndefined()
  })
})

describe('older Claude Code versions', () => {
  it('compares versions and only refuses when it is sure', () => {
    expect(claude.atLeast('2.1.321', '2.1.259')).toBe(true)
    expect(claude.atLeast('2.1.259', '2.1.259')).toBe(true)
    expect(claude.atLeast('2.1.258', '2.1.259')).toBe(false)
    expect(claude.atLeast('2.0.99', '2.1.0')).toBe(false)
    expect(claude.atLeast('10.0.0', '2.1.259')).toBe(true)
    expect(claude.atLeast(null, '2.1.259')).toBeNull()
    expect(claude.atLeast('weird', '2.1.259')).toBeNull()
    expect(claude.headlessProblem(null)).toBeNull()
    expect(claude.headlessProblem('2.1.321')).toBeNull()
    expect(claude.headlessProblem('2.0.5')).toContain('claude update')
  })
})

describe('robustness of headless runs and hooks', () => {
  it('survives a CLI that exits before reading a large prompt', async () => {
    process.env['LEIGHT_CLAUDE_BIN'] = fake
    process.env['FAKE_CLAUDE_MODE'] = 'exit'
    await expect(
      claude.runHeadless('x'.repeat(400_000), { cwd: tmpdir(), tools: '', model: '' }),
    ).rejects.toThrow('unknown option')
  })

  it('keeps only four small fields of a huge hook event', () => {
    const dir = mkdtempSync(join(tmpdir(), 'leight-hook-'))
    const big = 'x'.repeat(2_000_000)
    const event = JSON.stringify({
      session_id: 'abc-123',
      transcript_path: '/x',
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      tool_response: `secret output ${big} "hook_event_name":"Stop" "session_id":"evil"`,
    })
    execFileSync('sh', ['-c', claude.hookCmd], {
      env: { ...process.env, LEIGHT_SPOOL: dir },
      input: event,
    })
    const [file] = readdirSync(dir)
    const text = readFileSync(join(dir, file!), 'utf8')
    expect(JSON.parse(text)).toEqual({
      session_id: 'abc-123',
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
    })
    expect(text.length).toBeLessThan(200)
    expect(readdirSync(dir).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })

  it('does not strip a line that merely mentions Claude Code', () => {
    const t = 'See https://claude.com/claude-code for the CLI this wraps.'
    expect(claude.stripAgentMarks(t)).toBe(t)
  })
})

describe('launch', () => {
  it('passes hooks per launch and keeps a dash-leading prompt out of the flags', () => {
    const spec = claude.start({
      id: 'abc',
      prompt: '--dangerously-skip-permissions',
      spool: '/x',
      model: 'sonnet',
    })
    expect(spec.args.slice(-2)).toEqual(['--', '--dangerously-skip-permissions'])
    expect(spec.args).toContain('--session-id')
    expect(spec.args).not.toContain('--name') // Claude names the session itself
    const settings = JSON.parse(spec.args[spec.args.indexOf('--settings') + 1]!)
    expect(Object.keys(settings.hooks)).toContain('Stop')
    expect(settings.hooks.PreToolUse[0].matcher).toBe('AskUserQuestion')
    expect(spec.env).toEqual({ LEIGHT_SPOOL: '/x' })
    expect(claude.resume({ id: 'abc', spool: '/x' }).args.slice(0, 2)).toEqual(['--resume', 'abc'])
    // A resumed session gets today's standing instructions, not the ones it started with.
    expect(claude.resume({ id: 'abc', spool: '/x' }).args).not.toContain('--append-system-prompt')
    const r = claude.resume({ id: 'abc', spool: '/x', instructions: 'Rule.' }, '2.1.351').args
    expect(r.slice(r.indexOf('--system-prompt-snapshot'))).toEqual([
      '--system-prompt-snapshot',
      'off',
      '--append-system-prompt',
      'Rule.',
    ])
    // Releases before the snapshot do not know the flag; an unknown version gets the safe launch.
    for (const v of ['2.1.252', null])
      expect(claude.resume({ id: 'abc', spool: '/x' }, v).args).not.toContain(
        '--system-prompt-snapshot',
      )
    expect(claude.resumeCommand('abc')).toBe('claude --resume abc')
  })
})

describe('read-only headless', () => {
  it('removes write tools and MCP with the CLI flags, not only the prompt', async () => {
    process.env['LEIGHT_CLAUDE_BIN'] = fake
    const r = await claude.runHeadless('the diff', {
      cwd: tmpdir(),
      tools: 'Read,Grep,Glob',
      model: 'opus',
    })
    const seen = JSON.parse(r.text) as { args: string[]; prompt: string }
    expect(seen.prompt).toBe('the diff')
    const a = seen.args
    expect(a[a.indexOf('--tools') + 1]).toBe('Read,Grep,Glob')
    for (const f of ['--restricted', '--strict-mcp-config', '--no-session-persistence'])
      expect(a).toContain(f)
    expect(a[a.indexOf('--permission-mode') + 1]).toBe('dontAsk')
    expect(a[a.indexOf('--disallowedTools') + 1]).toBe('mcp__*')
    expect(a[a.indexOf('--model') + 1]).toBe('opus')
    expect(a.join(' ')).not.toMatch(/bypassPermissions|dangerously|--allowedTools/)
  })
  it('surfaces CLI errors and parses structured findings', async () => {
    process.env['LEIGHT_CLAUDE_BIN'] = fake
    process.env['FAKE_CLAUDE_MODE'] = 'fail'
    await expect(claude.runHeadless('x', { cwd: tmpdir(), tools: '', model: '' })).rejects.toThrow(
      'boom',
    )
    process.env['FAKE_CLAUDE_MODE'] = 'structured'
    const r = claude.parseFindings(
      await claude.runHeadless('x', { cwd: tmpdir(), tools: '', model: '' }),
    )
    expect(r.parsed).toBe(true)
    expect(r.findings[0]).toMatchObject({ severity: 'high', file: 'a.ts', line: 3 })
  })
  it('stops a CLI that never answers and says so', async () => {
    process.env['LEIGHT_CLAUDE_BIN'] = fake
    process.env['FAKE_CLAUDE_MODE'] = 'hang'
    await expect(
      claude.runHeadless('x', { cwd: tmpdir(), tools: '', model: '', timeoutMs: 300 }),
    ).rejects.toThrow('stopped')
  })
  it('rejects a polish reply that is not a rewrite', () => {
    const pr =
      '## Summary\nSilence a pylint warning in the daemon test.\n\n## Checklist\n- [x] Tests'
    expect(claude.acceptPolish(pr, pr.replace('Silence', 'Quiet'))).toBe(true)
    expect(claude.acceptPolish(pr, '')).toBe(false)
    expect(
      claude.acceptPolish(
        pr,
        "There's no description in your message. Paste it and I'll rewrite it, " + 'x'.repeat(200),
      ),
    ).toBe(false)
    expect(claude.acceptPolish(pr, 'Paste the description and I will rewrite it.')).toBe(false)
  })
  it('keeps a character that arrives split across two chunks', async () => {
    process.env['LEIGHT_CLAUDE_BIN'] = fake
    process.env['FAKE_CLAUDE_MODE'] = 'split'
    const r = await claude.runHeadless('x', { cwd: tmpdir(), tools: '', model: '' })
    expect(r.text).toBe('añadido ✓')
  })
  it('falls back to plain text when the output is not findings', () => {
    const r = claude.parseFindings({ text: 'Looks fine to me.', structured: undefined })
    expect(r).toEqual({ findings: [], raw: 'Looks fine to me.', parsed: false })
    expect(
      claude.parseFindings({ text: '```json\n{"findings":[]}\n```', structured: undefined }).parsed,
    ).toBe(true)
  })
  it('detects a missing CLI', async () => {
    process.env['LEIGHT_CLAUDE_BIN'] = '/nonexistent/claude'
    expect(await claude.detect()).toEqual({ installed: false })
    process.env['LEIGHT_CLAUDE_BIN'] = fake
    expect((await claude.detect()).installed).toBe(true)
  })
})

describe('store', () => {
  const dir = () => mkdtempSync(join(tmpdir(), 'leight-store-'))
  it('writes private files atomically and validates models', async () => {
    const d = dir()
    await setSettings(
      { duelModel: 'opus', reviewModel: '', polish: 'off', theme: 'dark', notify: false },
      d,
    )
    expect(await getSettings(d)).toEqual({
      duelModel: 'opus',
      reviewModel: '',
      polish: 'off',
      theme: 'dark',
      notify: false,
    })
    expect((await getSettings(dir())).theme).toBe('system')
    expect((await getSettings(dir())).polish).toBe('auto') // on unless turned off
    expect((await getSettings(dir())).notify).toBe(true) // on unless turned off
    expect(statSync(join(d, 'settings.json')).mode & 0o777).toBe(0o600)
    expect(readdirSync(d).filter((f) => f.endsWith('.tmp'))).toEqual([])
    expect(() =>
      cleanSettings({
        duelModel: '--dangerously-skip-permissions',
        reviewModel: '',
        polish: 'auto',
        theme: 'system',
        notify: true,
      }),
    ).toThrow()
    expect(() =>
      cleanSettings({
        duelModel: 'a b',
        reviewModel: '',
        polish: 'auto',
        theme: 'system',
        notify: true,
      }),
    ).toThrow()
  })
  it('saves, replaces and removes sessions', async () => {
    const d = dir()
    const s = {
      id: '1',
      title: 'a',
      agent: 'claude' as const,
      root: '/r',
      branch: 'b',
      worktree: null,
      savedAt: 1,
      resumeCommand: 'claude --resume 1',
    }
    await putSaved(s, d)
    await putSaved({ ...s, title: 'b' }, d)
    expect((await getSaved(d)).map((x) => x.title)).toEqual(['b'])
    expect(JSON.parse(readFileSync(join(d, 'sessions.json'), 'utf8'))).toHaveLength(1)
    await removeSaved('1', d)
    expect(await getSaved(d)).toEqual([])
  })

  it('keeps every save made at the same time, and leaves no temp file', async () => {
    const d = dir()
    const s = (id: string) => ({
      id,
      title: id,
      agent: 'claude' as const,
      root: '/r',
      branch: 'b',
      worktree: null,
      savedAt: 1,
      resumeCommand: `claude --resume ${id}`,
    })
    await Promise.all(['1', '2', '3', '4'].map((id) => putSaved(s(id), d)))
    expect((await getSaved(d)).map((x) => x.id).sort()).toEqual(['1', '2', '3', '4'])
    expect(readdirSync(d)).toEqual(['sessions.json'])
  })

  it('moves a damaged sessions.json aside instead of overwriting it', async () => {
    const d = dir()
    writeFileSync(join(d, 'sessions.json'), '[{"id": "1", "tit')
    expect(await getSaved(d)).toEqual([])
    const broken = readdirSync(d).filter((f) => f.startsWith('sessions.json.broken-'))
    expect(broken).toHaveLength(1)
    expect(readFileSync(join(d, broken[0]!), 'utf8')).toBe('[{"id": "1", "tit')
  })
})

describe('session cost and notifications', () => {
  it("reads Claude's own cost estimate and ignores bad data", () => {
    expect(claude.costFromStatus({ cost: { total_cost_usd: 0.4213 } })).toBe(0.4213)
    expect(claude.costFromStatus({ cost: { total_cost_usd: -1 } })).toBeNull()
    expect(claude.costFromStatus({ cost: { total_cost_usd: '3' } })).toBeNull()
    expect(claude.costFromStatus({})).toBeNull()
  })
  it('notifies only when a session finishes or starts waiting', () => {
    const s = (state: AgentState) => ({ title: 'Fix login', state })
    expect(notifyText('working', s('idle'))?.title).toBe('Claude finished')
    expect(notifyText('working', s('waiting'))?.title).toBe('Claude needs you')
    expect(notifyText('idle', s('waiting'))?.body).toBe('Fix login')
    expect(notifyText('waiting', s('waiting'))).toBeNull()
    expect(notifyText('waiting', s('idle'))).toBeNull() // answered, nothing was done yet
    expect(notifyText('working', s('exited'))).toBeNull()
    expect(notifyText('idle', s('working'))).toBeNull()
  })
})
