import { app, BrowserWindow, Menu } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const smokeTest = process.argv.includes('--smoke-test')

function desktopUrl() {
  const configured = process.env.PAPER_OS_DESKTOP_URL
  if (!configured) {
    throw new Error(
      'Packaged desktop startup is not supported yet. Use npm run desktop:dev.',
    )
  }
  const url = new URL(configured)
  if (url.origin !== 'http://127.0.0.1:5174' || url.pathname !== '/') {
    throw new Error(
      'The desktop renderer must use its trusted local development server.',
    )
  }
  return url
}

function createWindow(url) {
  const window = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'Paper OS',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  })

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event, destination) => {
    if (new URL(destination).origin !== url.origin) event.preventDefault()
  })
  window.webContents.on('will-redirect', (event, destination) => {
    if (new URL(destination).origin !== url.origin) event.preventDefault()
  })
  window.webContents.on('will-attach-webview', (event) =>
    event.preventDefault(),
  )
  window.once('ready-to-show', () => window.show())

  if (smokeTest) {
    window.webContents.once('did-finish-load', async () => {
      try {
        const rendererReady = await window.webContents.executeJavaScript(
          `document.querySelector('#root')?.childElementCount > 0
            && typeof window.require === 'undefined'
            && typeof process === 'undefined'`,
        )
        if (!rendererReady)
          throw new Error('The renderer did not mount securely.')
        const demoOpened = await window.webContents.executeJavaScript(
          `new Promise((resolve, reject) => {
            const button = [...document.querySelectorAll('button')]
              .find((item) => item.textContent?.includes('Open demo project'));
            if (!button) return reject(new Error('The demo project button was not rendered.'));
            button.click();
            const deadline = Date.now() + 15000;
            const check = () => {
              const error = document.querySelector('[role="alert"]');
              if (error) return reject(new Error(error.textContent || 'The demo project failed to open.'));
              if (document.querySelector('strong')?.textContent?.trim()) return resolve(true);
              if (Date.now() >= deadline) return reject(new Error('The demo project did not open in time.'));
              setTimeout(check, 100);
            };
            check();
          })`,
        )
        if (!demoOpened) throw new Error('The demo project did not open.')
        process.stdout.write(
          'Electron renderer and demo-project smoke test passed.\n',
        )
        app.quit()
      } catch (error) {
        process.stderr.write(
          `${error instanceof Error ? error.message : 'Electron renderer smoke test failed.'}\n`,
        )
        app.exit(1)
      }
    })
    window.webContents.on(
      'did-fail-load',
      (_event, code, description, _url, isMainFrame) => {
        if (!isMainFrame) return
        process.stderr.write(
          `Electron renderer failed to load (${code}): ${description}\n`,
        )
        app.exit(1)
      },
    )
  }

  void window.loadURL(url.href).catch((error) => {
    process.stderr.write(
      `${error instanceof Error ? error.message : 'The desktop renderer failed to load.'}\n`,
    )
    app.exit(1)
  })
}

app.whenReady().then(() => {
  try {
    app.setAppUserModelId('com.paper-os.desktop')
    const url = desktopUrl()
    Menu.setApplicationMenu(null)
    createWindow(url)
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : 'Desktop startup failed.'}\n`,
    )
    app.exit(1)
  }
})

app.on('window-all-closed', () => app.quit())
