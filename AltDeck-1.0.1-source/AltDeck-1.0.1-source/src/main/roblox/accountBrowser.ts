import { app, BrowserWindow, Menu, session, shell, type Session } from 'electron'
import { USER_AGENT } from '../../shared/constants'
import { logger, recordActivity } from '../logger'
import type { AccountsService } from './accounts'

const ROBLOX_URL = /^https:\/\/([a-z0-9-]+\.)*roblox\.com([/:?#]|$)/i
const HOME = 'https://www.roblox.com/home'

/**
 * A logged-in Roblox browser window for one account, seeded from the vault
 * cookie. Each account gets its own in-memory session; the ordinary app session
 * is never touched and the cookie never reaches the renderer.
 */
export class AccountBrowser {
  private windows = new Map<string, BrowserWindow>()
  private timers = new Map<string, NodeJS.Timeout>()
  private sessions = new Map<string, Session>()
  private opening = new Set<string>()

  constructor(private readonly accounts: AccountsService) {}

  async open(accountId: string): Promise<void> {
    const existing = this.windows.get(accountId)
    if (existing && !existing.isDestroyed()) {
      existing.show()
      existing.focus()

      // The vault cookie may have been rotated while this window was open
      // (manually, or by another launch). Re-seed it and refresh the page so
      // the window never keeps using a stale session.
      const current = this.accounts.record(accountId).cookie
      const existingSession = this.sessions.get(accountId)
      if (existingSession && current) {
        try {
          const cookies = await existingSession.cookies.get({ url: 'https://www.roblox.com' })
          const seeded = cookies.find((item) => item.name === '.ROBLOSECURITY')
          if (seeded?.value !== current) {
            await this.seedCookie(existingSession, current)
            existing.webContents.reload()
          }
        } catch {
          /* best effort */
        }
      }
      return
    }
    if (this.opening.has(accountId)) return
    this.opening.add(accountId)

    const record = this.accounts.record(accountId)
    const partition = `altdeck-browser-${accountId}`

    try {
      const ses = session.fromPartition(partition)
      this.sessions.set(accountId, ses)
      this.harden(ses)
      // Roblox serves a degraded page to the generic Electron user agent.
      // Present the same desktop Chrome string the HTTP client uses.
      ses.setUserAgent(USER_AGENT)
      await this.seedCookie(ses, record.cookie)

      const browser = new BrowserWindow({
        width: 1180,
        height: 840,
        minWidth: 760,
        minHeight: 560,
        show: false,
        center: true,
        title: `AltDeck Browser — @${record.username}`,
        backgroundColor: '#0b0d14',
        autoHideMenuBar: false,
        webPreferences: {
          partition,
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          webSecurity: true,
          spellcheck: false,
          devTools: !app.isPackaged
        }
      })
      this.windows.set(accountId, browser)

      browser.setMenu(this.buildMenu(browser, record.userId))

      browser.webContents.setWindowOpenHandler(({ url }) => {
        if (ROBLOX_URL.test(url)) void browser.loadURL(url)
        else if (url.startsWith('https://')) void shell.openExternal(url)
        return { action: 'deny' }
      })

      const guard = (event: Electron.Event, url: string): void => {
        if (url === 'about:blank') return
        if (!ROBLOX_URL.test(url)) {
          event.preventDefault()
          if (url.startsWith('https://')) void shell.openExternal(url)
        }
      }
      browser.webContents.on('will-navigate', guard)
      browser.webContents.on('will-redirect', guard)

      browser.webContents.on('page-title-updated', (event, title) => {
        event.preventDefault()
        browser.setTitle(`AltDeck · ${title || `@${record.username}`}`)
      })

      browser.once('ready-to-show', () => browser.show())
      browser.on('closed', () => {
        void this.shutdown(accountId)
      })

      this.startCookieSync(accountId, ses)

      await browser.loadURL(HOME).catch((error) => {
        logger.warn(`Account browser failed to load: ${String(error)}`)
      })
    } catch (error) {
      this.windows.delete(accountId)
      this.sessions.delete(accountId)
      recordActivity('error', `Could not open browser for @${record.username}: ${(error as Error).message}`, record.username)
      throw error
    } finally {
      this.opening.delete(accountId)
    }
  }

  closeAll(): void {
    for (const browser of this.windows.values()) {
      if (!browser.isDestroyed()) browser.close()
    }
  }

  private harden(ses: Session): void {
    ses.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false))
    ses.setPermissionCheckHandler(() => false)
    ses.on('will-download', (event) => event.preventDefault())
  }

  private async seedCookie(ses: Session, cookie: string): Promise<void> {
    try {
      await ses.cookies.set({
        url: 'https://www.roblox.com',
        name: '.ROBLOSECURITY',
        value: cookie,
        domain: '.roblox.com',
        path: '/',
        secure: true,
        httpOnly: true
      })
    } catch (error) {
      logger.warn(`Cookie seed with domain failed, retrying URL-only: ${String(error)}`)
      await ses.cookies.set({
        url: 'https://www.roblox.com',
        name: '.ROBLOSECURITY',
        value: cookie,
        secure: true,
        httpOnly: true
      })
    }
  }

  private startCookieSync(accountId: string, ses: Session): void {
    const timer = setInterval(() => {
      void this.syncCookie(accountId, ses)
    }, 5000)
    this.timers.set(accountId, timer)
  }

  private async syncCookie(accountId: string, ses: Session): Promise<void> {
    try {
      const cookies = await ses.cookies.get({ url: 'https://www.roblox.com' })
      const cookie = cookies.find((item) => item.name === '.ROBLOSECURITY' && item.value)
      if (!cookie?.value) return
      if (cookie.value !== this.accounts.record(accountId).cookie) {
        this.accounts.updateCookie(accountId, cookie.value)
      }
    } catch {
      /* vault locked or window closing */
    }
  }

  private async shutdown(accountId: string): Promise<void> {
    const timer = this.timers.get(accountId)
    if (timer) clearInterval(timer)
    this.timers.delete(accountId)
    this.windows.delete(accountId)

    const ses = this.sessions.get(accountId)
    this.sessions.delete(accountId)
    if (!ses) return

    await this.syncCookie(accountId, ses).catch(() => {})

    try {
      await ses.clearStorageData()
      await ses.clearCache()
    } catch {
      /* in-memory partition */
    }
  }

  private buildMenu(browser: BrowserWindow, userId: number): Menu {
    return Menu.buildFromTemplate([
      {
        label: 'Navigation',
        submenu: [
          {
            label: 'Back',
            accelerator: 'Alt+Left',
            click: () => browser.webContents.navigationHistory.goBack()
          },
          {
            label: 'Forward',
            accelerator: 'Alt+Right',
            click: () => browser.webContents.navigationHistory.goForward()
          },
          {
            label: 'Reload',
            accelerator: 'CmdOrCtrl+R',
            click: () => browser.webContents.reload()
          },
          {
            label: 'Roblox Home',
            accelerator: 'Alt+Home',
            click: () => void browser.loadURL(HOME)
          },
          { type: 'separator' },
          {
            label: 'Close',
            accelerator: 'CmdOrCtrl+W',
            click: () => browser.close()
          }
        ]
      },
      {
        label: 'Account',
        submenu: [
          {
            label: 'Open profile',
            click: () => {
              void browser.loadURL(`https://www.roblox.com/users/${userId}/profile`)
            }
          },
          {
            label: 'Open current page in default browser',
            click: () => {
              const url = browser.webContents.getURL()
              if (url.startsWith('https://')) void shell.openExternal(url)
            }
          }
        ]
      }
    ])
  }
}
