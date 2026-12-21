import { type Extension } from '@codemirror/state'
import { StreamLanguage } from '@codemirror/language'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { css } from '@codemirror/lang-css'
import { html } from '@codemirror/lang-html'
import { python } from '@codemirror/lang-python'
import { rust } from '@codemirror/lang-rust'
import { go } from '@codemirror/lang-go'
import { cpp } from '@codemirror/lang-cpp'
import { java } from '@codemirror/lang-java'
import { yaml } from '@codemirror/lang-yaml'
import { sql } from '@codemirror/lang-sql'
import { xml } from '@codemirror/lang-xml'
import { php } from '@codemirror/lang-php'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { toml } from '@codemirror/legacy-modes/mode/toml'
import { ruby } from '@codemirror/legacy-modes/mode/ruby'
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile'

const legacy = (mode: Parameters<typeof StreamLanguage.define>[0]): Extension =>
  StreamLanguage.define(mode)

// Highlighting by file name; unknown files stay plain text.
export function language(path: string): Extension {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  if (name === 'dockerfile' || name.startsWith('dockerfile.')) return legacy(dockerFile)
  if (name === 'rakefile' || name === 'gemfile') return legacy(ruby)
  const ext = name.slice(name.lastIndexOf('.') + 1)
  if (['ts', 'tsx', 'mts', 'cts'].includes(ext))
    return javascript({ typescript: true, jsx: ext === 'tsx' })
  if (['js', 'jsx', 'mjs', 'cjs'].includes(ext)) return javascript({ jsx: true })
  if (ext === 'json') return json()
  if (ext === 'md') return markdown()
  if (ext === 'css') return css()
  if (['html', 'htm'].includes(ext)) return html()
  if (ext === 'py') return python()
  if (ext === 'rs') return rust()
  if (ext === 'go') return go()
  if (['c', 'h', 'cpp', 'cc', 'cxx', 'hpp', 'hh'].includes(ext)) return cpp()
  if (ext === 'java') return java()
  if (['yml', 'yaml'].includes(ext)) return yaml()
  if (ext === 'sql') return sql()
  if (['xml', 'svg'].includes(ext)) return xml()
  if (ext === 'php') return php()
  if (['sh', 'bash'].includes(ext)) return legacy(shell)
  if (ext === 'toml') return legacy(toml)
  if (ext === 'rb') return legacy(ruby)
  return []
}
