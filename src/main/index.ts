import { app, BrowserWindow, dialog, nativeTheme, session } from 'electron'
import { join } from 'node:path'
import { contentSecurityPolicy } from './csp'
import { registerIpc } from './ipc'
import { getSettings } from './store'
import { fixPath } from './shellpath'
import { sweepStale } from './spool'

const dev = !app.isPackaged

// The renderer sandbox is part of the security model: refuse to run without it.
if (app.commandLine.hasSwitch('no-sandbox') || process.argv.includes('--no-sandbox')) {
  dialog.showErrorBox('Leight', 'Leight does not run with --no-sandbox.')
  app.exit(1)
}

// One window per config folder: two instances would write the same sessions.json.
if (!app.requestSingleInstanceLock()) app.exit(0)

// The name decides the window class that Linux docks use to match the icon (see build config).
app.setName('Leight')
app.setDesktopName?.('leight-ide.desktop')

// Memory: the GPU process alone costs about 100 MB, and a text UI does not need it.
// Set LEIGHT_GPU=1 to turn hardware acceleration back on (for example on a very large HiDPI screen).
if (!process.env['LEIGHT_GPU']) app.disableHardwareAcceleration()
// Leight makes no network requests, so the network service does not need its own process.
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2')

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 720,
    minHeight: 480,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0e0f11' : '#fbfaf7',
    autoHideMenuBar: true,
    icon: join(app.getAppPath(), 'assets/icon.png'),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      devTools: dev,
    },
  })

  win.once('ready-to-show', () => win.show())
  const ipc = registerIpc(win)
  win.on('closed', () => ipc.dispose())
  // The app never opens other windows or navigates away from its own page.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  // The page cancels unload while tabs have unsaved edits (App.tsx); ask before losing them.
  win.webContents.on('will-prevent-unload', (e) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: 'Discard unsaved changes?',
      detail: 'Some open files have unsaved edits.',
      buttons: ['Discard and close', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
    })
    if (choice === 0) e.preventDefault()
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (dev && devUrl) void win.loadURL(devUrl)
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

app.on('second-instance', () => {
  const win = BrowserWindow.getAllWindows()[0]
  if (win?.isMinimized()) win.restore()
  win?.focus()
})

// The PATH must be fixed before anything looks for claude or git.
void Promise.all([app.whenReady(), fixPath()]).then(async () => {
  // The page needs no camera, notifications, clipboard reads or anything else that asks.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, done) => done(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  void sweepStale()
  session.defaultSession.webRequest.onHeadersReceived((details, done) => {
    done({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [contentSecurityPolicy(dev)],
      },
    })
  })
  nativeTheme.themeSource = (await getSettings()).theme
  createWindow()
})

app.on('window-all-closed', () => app.quit())
