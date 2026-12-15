import { app, BrowserWindow, session } from 'electron'
import { join } from 'node:path'
import { contentSecurityPolicy } from './csp'
import { registerIpc } from './ipc'
import { fixPath } from './shellpath'

const dev = !app.isPackaged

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
    backgroundColor: '#090a0c',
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

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (dev && devUrl) void win.loadURL(devUrl)
  else void win.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

// The PATH must be fixed before anything looks for claude or git.
void Promise.all([app.whenReady(), fixPath()]).then(() => {
  session.defaultSession.webRequest.onHeadersReceived((details, done) => {
    done({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [contentSecurityPolicy(dev)],
      },
    })
  })
  createWindow()
})

app.on('window-all-closed', () => app.quit())
