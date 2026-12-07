import { app, BrowserWindow, nativeTheme, powerMonitor, session, shell } from 'electron'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { initLogger, recordActivity } from './logger'
import { getSettings, initSettings } from './store/settings'
import { Vault } from './store/vault'
import { RobloxProcessTracker } from './roblox/processes'
import { MutexHolder } from './roblox/mutex'
import { AccountsService } from './roblox/accounts'
import { AccountBrowser } from './roblox/accountBrowser'
import { Launcher } from './roblox/launcher'
import { LoginBrowser } from './roblox/loginBrowser'
import { LocalApi } from './api/localApi'
import { broadcast, disposeIpc, registerIpc } from './ipc'

// Portable/test mode: keep every artifact inside a caller-provided folder.
if (process.env.ALTDECK_USER_DATA) {
  try {
    mkdirSync(process.env.ALTDECK_USER_DATA, { recursive: true })
    app.setPath('userData', process.env.ALTDECK_USER_DATA)
  } catch {
    /* fall back to the default */
  }
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  // AltDeck never uses WebAuthn; turning it off keeps the sign-in window on the
  // password form instead of Windows Hello passkey prompts.
  app.commandLine.appendSwitch('disable-blink-features', 'WebAuthentication')
  app.enableSandbox()
  void bootstrap()
}

let mainWindow: BrowserWindow | null = null
let vault: Vault
let tracker: RobloxProcessTracker
let mutex: MutexHolder
let accounts: AccountsService
let launcher: Launcher
let browser: AccountBrowser
let login: LoginBrowser
let api: LocalApi
let lastActivity = Date.now()
let lockTimer: NodeJS.Timeout | null = null
let refreshTimer: NodeJS.Timeout | null = null

function touch(): void {
  lastActivity = Date.now()
}

function lock(reason: string): void {
  if (!vault?.isUnlocked) return
  vault.lock(reason)
}

function applySettings(): void {
  const settings = getSettings()
  nativeTheme.themeSource = settings.theme
  if (settings.multiInstance) {
    void mutex.start()
  } else {
    mutex.stop()
  }
}

function applyTitleBarOverlay(): void {
  const dark = nativeTheme.shouldUseDarkColors
  for (const window of BrowserWindow.getAllWindows()) {
    try {
      window.setTitleBarOverlay({
        color: dark ? '#0a0c12' : '#f2f3f8',
        symbolColor: dark ? '#c9cde0' : '#1a1d2e',
        height: 40
      })
    } catch {
      /* not supported on this platform */
    }
  }
}

function createWindow(): void {
  const dark = nativeTheme.shouldUseDarkColors
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1080,
    minHeight: 660,
    show: false,
    backgroundColor: dark ? '#0a0c12' : '#f2f3f8',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: dark ? '#0a0c12' : '#f2f3f8',
      symbolColor: dark ? '#c9cde0' : '#1a1d2e',
      height: 40
    },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      devTools: !app.isPackaged
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    mainWindow = null
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url)
      const host = parsed.hostname.toLowerCase()
      if (parsed.protocol === 'https:' && (host === 'roblox.com' || host.endsWith('.roblox.com'))) {
        void shell.openExternal(parsed.toString())
      }
    } catch {
      /* ignore malformed links */
    }
    return { action: 'deny' }
  })

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const allowed = process.env.ELECTRON_RENDERER_URL
    if (allowed && url.startsWith(allowed)) return
    event.preventDefault()
  })

  mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault())

  const rendererUrl = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && rendererUrl) {
    void mainWindow.loadURL(rendererUrl)
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

async function bootstrap(): Promise<void> {
  await app.whenReady()

  app.setAppUserModelId('app.altdeck.desktop')
  initLogger()
  initSettings()
  nativeTheme.themeSource = getSettings().theme

  // Hardening: no permissions are needed by this app.
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const dev = !app.isPackaged && !!process.env.ELECTRON_RENDERER_URL
    const script = dev ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'" : "script-src 'self'"
    const connect = dev
      ? "connect-src 'self' http://localhost:* ws://localhost:* http://127.0.0.1:* ws://127.0.0.1:*"
      : "connect-src 'self'"
    const csp = [
      "default-src 'self'",
      script,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https://*.rbxcdn.com https://*.roblox.com",
      "font-src 'self' data:",
      connect,
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'"
    ].join('; ')

    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [csp]
      }
    })
  })

  vault = new Vault()
  await vault.init()
  tracker = new RobloxProcessTracker()
  mutex = new MutexHolder()
  accounts = new AccountsService(vault, tracker)
  launcher = new Launcher(accounts, tracker, mutex, getSettings)
  browser = new AccountBrowser(accounts)
  login = new LoginBrowser()
  api = new LocalApi({
    accounts,
    launcher,
    getSettings,
    getToken: () => (vault.isUnlocked ? vault.getApiToken() : '')
  })

  vault.onLock = (reason) => {
    browser.closeAll()
    login.cancel()
    broadcast('vault:locked', reason)
  }

  tracker.onUpdate((running) => {
    if (!vault.isUnlocked) return
    const map: Record<string, number> = {}
    for (const account of vault.document.accounts) {
      const pid = running[account.browserTrackerId]
      if (pid) map[account.id] = pid
    }
    broadcast('running:changed', map)
  })
  tracker.start()

  applySettings()
  if (getSettings().localApiEnabled) await api.start()
  registerIpc({
    vault,
    accounts,
    launcher,
    browser,
    tracker,
    mutex,
    login,
    api,
    mainWindow: () => mainWindow,
    touch,
    applySettings
  })

  createWindow()
  applyTitleBarOverlay()
  nativeTheme.on('updated', applyTitleBarOverlay)

  powerMonitor.on('lock-screen', () => lock('Windows session locked'))
  powerMonitor.on('suspend', () => lock('System suspended'))

  lockTimer = setInterval(() => {
    const minutes = getSettings().autoLockMinutes
    if (!vault.isUnlocked || minutes <= 0) return
    if (Date.now() - lastActivity > minutes * 60_000) {
      lock(`Idle for ${minutes} minutes`)
    }
  }, 20_000)

  refreshTimer = setInterval(() => void refreshStaleCookies(), 6 * 60 * 60_000)
  setTimeout(() => void refreshStaleCookies(), 90_000)

  recordActivity('info', `AltDeck started (Electron ${process.versions.electron})`)
}

async function refreshStaleCookies(): Promise<void> {
  if (!vault?.isUnlocked) return
  const settings = getSettings()
  if (!settings.autoRefreshCookies) return

  const now = Date.now()
  const stale = vault.document.accounts.filter((account) => {
    if (account.status === 'expired') return false
    const lastUsed = account.lastUsedAt ? new Date(account.lastUsedAt).getTime() : 0
    if (!lastUsed || now - lastUsed < settings.refreshAfterDays * 86_400_000) return false
    const lastRefresh = account.lastRefreshAt ? new Date(account.lastRefreshAt).getTime() : 0
    return now - lastRefresh >= 7 * 86_400_000
  })

  for (const account of stale.slice(0, 20)) {
    try {
      await accounts.refreshCookies([account.id])
    } catch {
      /* individual failures are already logged */
    }
    await new Promise((resolve) => setTimeout(resolve, 5000))
  }
}

app.on('second-instance', () => {
  if (!mainWindow) return
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
})

app.on('window-all-closed', () => app.quit())

app.on('before-quit', () => {
  if (lockTimer) clearInterval(lockTimer)
  if (refreshTimer) clearInterval(refreshTimer)
  try {
    vault?.flush()
  } catch {
    /* best effort */
  }
  tracker?.stop()
  mutex?.stop()
  browser?.closeAll()
  login?.cancel()
  void api?.stop()
  disposeIpc()
})

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-navigate', (event) => event.preventDefault())
})
