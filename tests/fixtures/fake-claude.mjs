#!/usr/bin/env node
// Stand-in for `claude` in tests. Never calls an API.
// -p: echoes its arguments and stdin as the JSON result.
// interactive: reports hook events and a status line to $LEIGHT_SPOOL like the real CLI would,
// writes result.txt in its working directory, then stays alive until killed.
import { readFileSync, writeFileSync } from 'node:fs'
const args = process.argv.slice(2)
const arg = (n) => args[args.indexOf(n) + 1]
const send = (name, body) => {
  const dir = process.env.LEIGHT_SPOOL
  // FAKE_CLAUDE_NO_HOOKS: what a policy that blocks hooks looks like from outside
  if (!dir || process.env.FAKE_CLAUDE_NO_HOOKS) return
  const f = `${dir}/${name}`
  writeFileSync(f + '.tmp', JSON.stringify(body))
  import('node:fs').then((fs) => fs.renameSync(f + '.tmp', f + '.json'))
}
if (args.includes('--version')) {
  console.log(process.env.FAKE_CLAUDE_VERSION ?? '9.9.9 (Fake Claude)')
} else if (args.includes('stream-json')) {
  // `claude -p /context --output-format stream-json`: only the startup event matters here.
  console.log(
    JSON.stringify({
      type: 'system',
      subtype: 'init',
      slash_commands: ['ponytail:ponytail', 'humanizer:humanizer', 'compact', 'mcp__x__y'],
    }),
  )
  console.log(JSON.stringify({ type: 'result', subtype: 'success', total_cost_usd: 0 }))
} else if (args.includes('-p') && process.env.FAKE_CLAUDE_MODE === 'exit') {
  // a CLI that refuses to start (rejected flag, not signed in) without reading its input
  console.error('error: unknown option --restricted')
  process.exit(2)
} else if (args.includes('-p')) {
  const prompt = readFileSync(0, 'utf8')
  if (prompt.startsWith('/humanizer:humanizer')) {
    // pretend the skill rewrote the text, and left an attribution line in
    const text = prompt.split('\n\n').slice(1).join('\n\n')
    console.log(JSON.stringify({ result: `polished: ${text}\n\nGenerated with Claude Code` }))
    process.exit(0)
  }
  if (process.env.FAKE_CLAUDE_MODE === 'hang') {
    setInterval(() => undefined, 1000) // never answers
  } else if (process.env.FAKE_CLAUDE_MODE === 'structured') {
    console.log(
      JSON.stringify({
        result: '',
        structured_output: { findings: [{ severity: 'high', file: 'a.ts', line: 3, text: 'bad' }] },
      }),
    )
  } else if (process.env.FAKE_CLAUDE_MODE === 'split') {
    // one multi-byte character cut in half across two writes, as a pipe may deliver it
    const buf = Buffer.from(JSON.stringify({ result: 'añadido ✓' }) + '\n')
    const cut = buf.indexOf(0xc3) + 1
    process.stdout.write(buf.subarray(0, cut))
    setTimeout(() => process.stdout.write(buf.subarray(cut)), 50)
  } else if (process.env.FAKE_CLAUDE_MODE === 'fail') {
    console.log(JSON.stringify({ is_error: true, result: 'boom' }))
  } else {
    console.log(JSON.stringify({ result: JSON.stringify({ args, prompt }) }))
  }
} else {
  const id = arg('--session-id') ?? arg('--resume')
  console.log(`fake claude ${id}`)
  console.log(`prompt: ${args.at(-1)}`)
  send(`1-prompt-${id}`, { session_id: id, hook_event_name: 'UserPromptSubmit' })
  writeFileSync('result.txt', `written by ${id}\n`)
  writeFileSync(`file-${id.slice(0, 4)}.txt`, `only ${id}\n`)
  console.log(`args: ${args.join(' ')}`)
  setTimeout(() => {
    send(
      'status-' + id,
      process.env.FAKE_CLAUDE_PLAIN_STATUS
        ? { session_id: id, context_window: { used_percentage: 12 } }
        : {
            session_id: id,
            context_window: {
              used_percentage: 38,
              total_input_tokens: 380000,
              context_window_size: 1000000,
            },
            rate_limits: {
              five_hour: { used_percentage: 42, resets_at: Math.floor(Date.now() / 1000) + 3600 },
              seven_day: { used_percentage: 85, resets_at: Math.floor(Date.now() / 1000) + 172800 },
            },
          },
    )
    send(`2-stop-${id}`, { session_id: id, hook_event_name: 'Stop' })
  }, 300)
  process.stdin.resume()
}
