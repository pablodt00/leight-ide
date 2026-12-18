import { useEffect, useRef } from 'preact/hooks'

// Ctrl+B is not here on purpose: Claude Code (and tmux) use it, so it must reach the terminal.
const APP_KEYS = (e: KeyboardEvent) =>
  e.ctrlKey &&
  !e.altKey &&
  !e.metaKey &&
  ((!e.shiftKey && (e.key === '1' || e.key === '2' || e.key === '3')) ||
    (e.shiftKey && ['p', 'b', 'e'].includes(e.key.toLowerCase())))

const quiet = () => {} // calls about a session that is already gone are harmless

// One xterm per mounted session; unmounting disposes it and a re-mount repaints from sessions.buffer.
export function TerminalView(props: { sessionId: string; hidden?: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let dispose = () => {}
    let dead = false
    // xterm is loaded the first time a terminal is shown.
    void Promise.all([
      import('@xterm/xterm'),
      import('@xterm/addon-fit'),
      import('@xterm/xterm/css/xterm.css'),
    ]).then(([{ Terminal: XTerm }, { FitAddon }]) => {
      if (!dead) dispose = mount(XTerm, FitAddon)
    })
    return () => {
      dead = true
      dispose()
    }
    function mount(
      XTerm: typeof import('@xterm/xterm').Terminal,
      FitAddon: typeof import('@xterm/addon-fit').FitAddon,
    ) {
      const id = props.sessionId
      let disposed = false
      const L = window.leight
      const css = getComputedStyle(document.documentElement)
      const v = (n: string) => css.getPropertyValue(n).trim()
      const term = new XTerm({
        scrollback: 5000,
        fontFamily: `'IBM Plex Mono', 'DejaVu Sans Mono', monospace`,
        fontSize: 12.5,
        cursorBlink: true,
        allowProposedApi: false,
        theme: {
          background: v('--panel'),
          foreground: v('--text'),
          cursor: v('--accent-text'),
          selectionBackground: '#5e6ad266',
        },
      })
      const fit = new FitAddon()
      term.loadAddon(fit)
      // Let the app see Ctrl+1/2/3 and Ctrl+Shift+P/B/E; everything else (Ctrl+C, Ctrl+R...) stays with the terminal.
      term.attachCustomKeyEventHandler((e) => !(e.type === 'keydown' && APP_KEYS(e)))
      term.open(host.current!)

      let ready = false
      const queue: string[] = []
      const unData = L.sessions.onData((sid, data) => {
        if (sid !== id) return
        if (disposed) return
        if (ready) term.write(data)
        else queue.push(data)
      })
      const sync = () => {
        try {
          fit.fit()
          L.sessions.resize(id, term.cols, term.rows).catch(quiet)
        } catch {
          /* host not visible yet */
        }
      }
      sync()
      // shortcut: output arriving between subscribing and reading the buffer may be painted twice; fine for a repaint.
      void L.sessions
        .buffer(id)
        .catch(() => '')
        .then((buf) => {
          if (disposed) return
          if (buf) term.write(buf)
          queue.forEach((d) => term.write(d))
          ready = true
          queue.length = 0
        })
      const onKeys = term.onData((d) => void L.sessions.write(id, d).catch(quiet))
      let raf = 0
      const ro = new ResizeObserver(() => {
        cancelAnimationFrame(raf)
        raf = requestAnimationFrame(sync)
      })
      ro.observe(host.current!)
      return () => {
        disposed = true
        cancelAnimationFrame(raf)
        ro.disconnect()
        onKeys.dispose()
        unData()
        term.dispose()
      }
    }
  }, [props.sessionId])
  return <div class="term-host" ref={host} hidden={props.hidden} />
}
