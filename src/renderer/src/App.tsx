import { useEffect } from 'preact/hooks'
import { go, togglePanel } from './actions'
import { dirtyTabs, init, set, useStore } from './store'
import { Header } from './components/Header'
import { Rail } from './components/Rail'
import { Splitter } from './components/Splitter'
import { StatusBar } from './components/StatusBar'
import { AgentView } from './components/AgentView'
import { GitView } from './components/Git'
import { EditorView } from './components/Editor'
import { SettingsView } from './components/Settings'
import { Palette } from './components/Palette'
import { Banner, ConfirmHost, ErrorBoundary } from './components/common'
import './editor'

export function App() {
  const view = useStore((s) => s.view)
  const railOpen = useStore((s) => !s.collapsed.rail)
  const palette = useStore((s) => s.palette)
  useEffect(() => {
    void init()
    // One global shortcut listener. xterm lets these keys through (see Terminal.tsx).
    // Plain Ctrl+B is not used: Claude Code and tmux need it in the terminal.
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || e.altKey || e.metaKey) return
      const k = e.key.toLowerCase()
      if (e.shiftKey && k === 'p') {
        e.preventDefault()
        set({ palette: true })
      } else if (e.shiftKey && (k === 'b' || k === 'e')) {
        e.preventDefault()
        togglePanel(k === 'b' ? 'aside' : 'rail')
      } else if (!e.shiftKey && (e.key === '1' || e.key === '2' || e.key === '3')) {
        e.preventDefault()
        go(e.key === '1' ? 'agent' : e.key === '2' ? 'editor' : 'git')
      }
    }
    // Closing the window with unsaved tabs: main shows the actual question.
    const onUnload = (e: BeforeUnloadEvent) => {
      if (dirtyTabs().length) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    // Main can ask which files are unsaved: webContents.executeJavaScript('window.__leightDirty()')
    ;(window as unknown as { __leightDirty: () => string[] }).__leightDirty = () =>
      dirtyTabs().map((t) => t.path)
    window.addEventListener('keydown', onKey)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('beforeunload', onUnload)
    }
  }, [])
  return (
    <>
      <Header />
      <Banner area="app" />
      <div class="body">
        <Rail />
        {railOpen && <Splitter id="rail" dir={1} label="Resize the sessions panel" />}
        <div class="workspace">
          <ErrorBoundary key={view}>
            {view === 'agent' && <AgentView />}
            {view === 'editor' && <EditorView />}
            {view === 'git' && <GitView />}
            {view === 'settings' && <SettingsView />}
          </ErrorBoundary>
        </div>
      </div>
      <StatusBar />
      {palette && <Palette />}
      <ConfirmHost />
    </>
  )
}
