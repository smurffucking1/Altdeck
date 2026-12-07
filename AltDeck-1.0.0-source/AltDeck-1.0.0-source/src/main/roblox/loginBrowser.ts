import { BrowserWindow, session, shell, type Session } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { logger } from '../logger'
import { parseLoginBody } from './loginBody'

export interface LoginResult {
  cookie: string
  typedUsername: string
  password: string
}

const ROBLOX_URL = /^https:\/\/([a-z0-9-]+\.)*roblox\.com([/:?#]|$)/i

const LOGIN_URLS = [
  'https://auth.roblox.com/*login*',
  'https://www.roblox.com/*login*'
]

/**
 * A disposable, isolated browser window for Roblox sign-in.
 *
 * The window uses its own in-memory session partition, so the app's main
 * session never receives Roblox cookies and two sign-ins can never mix. We
 * read the resulting `.ROBLOSECURITY` cookie from that partition and (only when
 * the user opted in) capture the password from the login request body so it can
 * be encrypted in the vault. No preload or script is injected into Roblox.
 */
export class LoginBrowser {
  private window: BrowserWindow | null = null
  private session: Session | null = null
  private resolve: ((result: LoginResult | null) => void) | null = null
  private poll: NodeJS.Timeout | null = null
  private finishing = false
  private typedUsername = ''
  private capturedPassword = ''

  get isOpen(): boolean {
    return this.window !== null
  }

  async open(parent: BrowserWindow | null): Promise<LoginResult | null> {
    if (this.window) throw new Error('A Roblox sign-in window is already open')

    this.finishing = false
    this.typedUsername = ''
    this.capturedPassword = ''

    const partition = `altdeck-login-${randomUUID()}`
    const ses = session.fromPartition(partition)
    this.session = ses
    this.harden(ses)
    this.captureCredentials(ses)

    const window = new BrowserWindow({
      width: 520,
      height: 780,
      minWidth: 420,
      minHeight: 600,
      show: false,
      center: true,
      title: 'AltDeck — Sign in to Roblox',
      backgroundColor: '#0b0d14',
      autoHideMenuBar: true,
      parent: parent ?? undefined,
      modal: false,
      webPreferences: {
        partition,
        preload: join(__dirname, '../preload/login.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        spellcheck: false,
        devTools: false
      }
    })
    this.window = window
    window.setMenu(null)

    window.webContents.setWindowOpenHandler(({ url }) => {
      if (ROBLOX_URL.test(url)) void window.loadURL(url)
      return { action: 'deny' }
    })

    const allowRobloxNavigation = (event: Electron.Event, url: string): void => {
      if (url === 'about:blank') return
      if (!ROBLOX_URL.test(url)) {
        event.preventDefault()
        if (url.startsWith('https://')) void shell.openExternal(url)
      }
    }
    window.webContents.on('will-navigate', allowRobloxNavigation)
    window.webContents.on('will-redirect', allowRobloxNavigation)

    window.once('ready-to-show', () => window.show())

    const result = new Promise<LoginResult | null>((resolve) => {
      this.resolve = resolve
    })

    window.on('closed', () => {
      this.window = null
      const resolve = this.resolve
      this.resolve = null
      if (!this.finishing) resolve?.(null)
      void this.cleanup()
    })

    this.startPolling()
    void window.loadURL('https://www.roblox.com/login').catch((error) => {
      logger.warn(`Sign-in window failed to load: ${String(error)}`)
    })

    return result
  }

  cancel(): void {
    this.window?.close()
  }

  private harden(ses: Session): void {
    ses.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false))
    ses.setPermissionCheckHandler(() => false)
    ses.on('will-download', (event) => event.preventDefault())
  }

  private captureCredentials(ses: Session): void {
    ses.webRequest.onBeforeRequest({ urls: LOGIN_URLS }, (details, callback) => {
      try {
        const body = (details.uploadData ?? [])
          .map((item) => item.bytes)
          .filter((bytes): bytes is Buffer => !!bytes)
          .map((bytes) => bytes.toString('utf8'))
          .join('')

        if (body) this.readLoginBody(body)
      } catch {
        /* credential capture is best-effort and must never block login */
      }
      callback({})
    })
  }

  private readLoginBody(body: string): void {
    const parsed = parseLoginBody(body)
    if (parsed.username) this.typedUsername = parsed.username
    if (parsed.password) this.capturedPassword = parsed.password
  }

  private startPolling(): void {
    this.poll = setInterval(() => {
      void this.checkForSession()
    }, 800)
  }

  private async checkForSession(): Promise<void> {
    if (!this.session || this.finishing) return

    try {
      const cookies = await this.session.cookies.get({ url: 'https://www.roblox.com' })
      const cookie = cookies.find((item) => item.name === '.ROBLOSECURITY' && item.value)
      if (!cookie?.value) return

      this.finish({
        cookie: cookie.value,
        typedUsername: this.typedUsername,
        password: this.capturedPassword
      })
    } catch (error) {
      logger.warn(`Sign-in cookie poll failed: ${String(error)}`)
    }
  }

  private finish(result: LoginResult): void {
    if (this.finishing) return
    this.finishing = true
    if (this.poll) {
      clearInterval(this.poll)
      this.poll = null
    }

    const resolve = this.resolve
    this.resolve = null
    resolve?.(result)
    this.window?.close()
  }

  private async cleanup(): Promise<void> {
    if (this.poll) {
      clearInterval(this.poll)
      this.poll = null
    }
    this.capturedPassword = ''
    this.typedUsername = ''
    const ses = this.session
    this.session = null
    if (!ses) return

    try {
      await ses.clearStorageData()
      await ses.clearCache()
    } catch {
      /* the partition is in-memory and will die with the app anyway */
    }
  }
}
