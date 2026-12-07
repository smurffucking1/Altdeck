const { app, BrowserWindow, clipboard, dialog, session } = require('electron')
const { randomUUID } = require('node:crypto')
const path = require('node:path')

const ROBLOX_URL = /^https:\/\/([a-z0-9-]+\.)*roblox\.com([/:?#]|$)/i
const TEST_MODE = process.env.COOKIE_GRAB_TEST === '1'

// Match AltDeck's sign-in window: no Windows Hello passkey prompts.
app.commandLine.appendSwitch('disable-blink-features', 'WebAuthentication')

let windowRef = null
let finished = false
let pollTimer = null
let targetSession = null

function guardNavigation(event, url) {
  if (url === 'about:blank') return
  if (!ROBLOX_URL.test(url)) event.preventDefault()
}

async function capture(value) {
  if (finished) return
  finished = true
  if (pollTimer) clearInterval(pollTimer)

  await clipboard.writeText(value)

  console.log('')
  console.log('=== .ROBLOSECURITY (copied to clipboard) ===')
  console.log(value)
  console.log('=== end ===')
  console.log('')

  if (!TEST_MODE) {
    await dialog.showMessageBox(windowRef, {
      type: 'warning',
      title: 'Cookie captured',
      message: '.ROBLOSECURITY copied to your clipboard.',
      detail:
        'Paste it into AltDeck with Add account → Paste cookie.\n\n' +
        'This tool does not auto-clear the clipboard after it closes. Clear it when you are done.\n\n' +
        'Anyone with this cookie can access the account. Do not share it.',
      buttons: ['OK']
    })
  }

  try {
    await targetSession.clearStorageData()
    await targetSession.clearCache()
  } catch {
    /* in-memory partition */
  }

  if (windowRef && !windowRef.isDestroyed()) windowRef.close()
  app.quit()
}

app.whenReady().then(async () => {
  const partition = `cookie-grab-${randomUUID()}`
  targetSession = session.fromPartition(partition)

  targetSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false))
  targetSession.setPermissionCheckHandler(() => false)
  targetSession.on('will-download', (event) => event.preventDefault())

  windowRef = new BrowserWindow({
    width: 520,
    height: 780,
    minWidth: 420,
    minHeight: 600,
    show: false,
    center: true,
    title: 'Roblox cookie grabber',
    backgroundColor: '#0b0d14',
    autoHideMenuBar: true,
    webPreferences: {
      partition,
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged
    }
  })

  windowRef.setMenu(null)
  windowRef.once('ready-to-show', () => windowRef.show())
  windowRef.on('closed', () => {
    windowRef = null
    if (!finished) app.quit()
  })

  windowRef.webContents.setWindowOpenHandler(({ url }) => {
    if (ROBLOX_URL.test(url)) void windowRef.loadURL(url)
    return { action: 'deny' }
  })
  windowRef.webContents.on('will-navigate', guardNavigation)
  windowRef.webContents.on('will-redirect', guardNavigation)

  await windowRef.loadURL('https://www.roblox.com/login').catch((error) => {
    console.error('Could not load the Roblox login page:', error.message)
  })

  pollTimer = setInterval(async () => {
    if (finished || !targetSession) return
    try {
      const cookies = await targetSession.cookies.get({ url: 'https://www.roblox.com' })
      const cookie = cookies.find((item) => item.name === '.ROBLOSECURITY' && item.value)
      if (cookie?.value) await capture(cookie.value)
    } catch (error) {
      console.error('Cookie poll failed:', error.message)
    }
  }, 700)
})

app.on('window-all-closed', () => app.quit())
