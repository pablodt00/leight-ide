import type { SecretHit } from '../shared/api'

// Every quantifier is bounded: a hostile file with a 200 KB line must not freeze the app.
const VALUE = String.raw`[A-Za-z0-9_\-+/=.]`
const PATTERNS: [string, RegExp][] = [
  ['private key', /-----BEGIN [A-Z ]{0,30}PRIVATE KEY-----/],
  ['AWS access key id', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,100}|github_pat_[A-Za-z0-9_]{30,120})/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,100}/],
  ['Stripe live key', /\b[sr]k_live_[A-Za-z0-9]{16,100}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['npm token', /\bnpm_[A-Za-z0-9]{36}\b/],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,500}\.eyJ[A-Za-z0-9_-]{10,500}\.[A-Za-z0-9_-]{10,500}/],
  ['API key (sk-)', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,200}/],
  [
    'password in a URL',
    /\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@]{1,64}:(?!(?:password|pass|\*+|x+|<|\$|\{)[^\s@]{0,20}@)[^\s@/]{4,100}@[^\s/]{1,100}/i,
  ],
  [
    // "api_key": "abc..." and api_key = 'abc...'
    'hard-coded secret',
    new RegExp(
      String.raw`(?:api[_-]?key|secret|token|passw(?:or)?d|credential)[\w-]{0,30}["']?\s*[:=]\s*["'](?![^"']{0,100}(?:example|placeholder|your|xxxx|changeme))${VALUE}{16,200}["']`,
      'i',
    ),
  ],
  [
    // .env and YAML style, no quotes: API_KEY=3f9a..., password: hunter2hunter2hunter2
    'secret in a settings line',
    new RegExp(
      String.raw`(?:api[_-]?key|secret|token|passw(?:or)?d|credential)[\w-]{0,30}\s*[:=]\s*(?!process\.|os\.|env\.|\$|\{|<)(?=${VALUE}{0,200}\d)(?=${VALUE}{0,200}[A-Za-z])(?!${VALUE}{0,200}(?:example|placeholder|your|xxxx|changeme))${VALUE}{20,200}(?:\s|$)`,
      'i',
    ),
  ],
]

// Only the file-name header lines of a diff are skipped; every other line is sent to the model,
// including removed ones (deleting a hard-coded key still shows it).
const HEADER = /^(?:diff --git |index |--- a\/|\+\+\+ b\/|--- \/dev\/null|\+\+\+ \/dev\/null)/

// Returns only the kind and the 1-based line, never the value.
export function scanSecrets(text: string): SecretHit[] {
  const isDiff = /^(?:diff --git |@@ )/m.test(text)
  const hits: SecretHit[] = []
  text.split('\n').forEach((raw, i) => {
    if (isDiff && HEADER.test(raw)) return
    const line = raw.slice(0, 4000)
    for (const [kind, re] of PATTERNS) if (re.test(line)) hits.push({ line: i + 1, kind })
  })
  return hits
}
