import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Tests must never read or write the developer's real config, data or home.
const root = mkdtempSync(join(tmpdir(), 'leight-test-env-'))
process.env['HOME'] = join(root, 'home')
process.env['XDG_CONFIG_HOME'] = join(root, 'config')
process.env['XDG_DATA_HOME'] = join(root, 'data')
