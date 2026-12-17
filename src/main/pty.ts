import { spawn, type IPty } from 'node-pty'

const KEEP = 200_000 // bytes of output kept per session so a re-mounted terminal can repaint

export class Pty {
  private p: IPty
  private chunks: string[] = []
  private size = 0
  // Settles when the process has ended, so callers can wait before deleting its working folder.
  readonly exited: Promise<void>
  constructor(
    file: string,
    args: string[],
    cwd: string,
    env: Record<string, string>,
    onData: (d: string) => void,
    onExit: (code: number) => void,
  ) {
    // Drop Electron/Vite variables so the agent does not inherit our dev setup.
    const base = Object.fromEntries(
      Object.entries(process.env).filter(([k, v]) => v !== undefined && !k.startsWith('ELECTRON_')),
    )
    let ended!: () => void
    this.exited = new Promise((r) => (ended = r))
    this.p = spawn(file, args, {
      name: 'xterm-256color',
      cols: 100,
      rows: 30,
      cwd,
      env: { ...base, ...env } as Record<string, string>,
    })
    this.p.onData((d) => {
      this.chunks.push(d)
      this.size += d.length
      while (this.size > KEEP && this.chunks.length > 1) this.size -= this.chunks.shift()!.length
      onData(d)
    })
    this.p.onExit(({ exitCode }) => {
      ended()
      onExit(exitCode)
    })
  }
  buffer = () => this.chunks.join('')
  write = (d: string) => this.p.write(d)
  resize = (c: number, r: number) => {
    if (c > 0 && r > 0) this.p.resize(Math.min(c, 1000), Math.min(r, 1000))
  }
  kill = () => {
    try {
      this.p.kill()
    } catch {
      /* already gone */
    }
  }
}
