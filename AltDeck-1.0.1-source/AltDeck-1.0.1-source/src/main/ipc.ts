import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, shell } from 'electron'
import { randomToken } from './crypto'
import { clearActivity, getActivity, recordActivity } from './logger'
import type { LocalApi } from './api/localApi'
import type { AccountsService } from './roblox/accounts'
import type { AccountBrowser } from './roblox/accountBrowser'
import type { Launcher } from './roblox/launcher'
import type { LoginBrowser } from './roblox/loginBrowser'
import type { MutexHolder } from './roblox/mutex'
import type { RobloxProcessTracker } from './roblox/processes'
import type { Vault } from './store/vault'
import { rememberGame, getSettings, patchSettings } from './store/settings'
import { fetchGameInfo, fetchServers, searchGames } from './roblox/servers'
import type {
  AccountInput,
  AccountPatch,
  CreateVaultRequest,
  LaunchRequest,
  LoginRequest,
  Settings,
  UnlockRequest
} from '../shared/types'
import { writeFileSync } from 'node:fs'

export interface IpcContext {
  vault: Vault
  accounts: AccountsService
  launcher: Launcher
  browser: AccountBrowser
  tracker: RobloxProcessTracker
  mutex: MutexHolder
  login: LoginBrowser
  api: LocalApi
  mainWindow: () => BrowserWindow | null
  touch: () => void
  applySettings: () => void
}

export function broadcast(channel: string, payload?: unknown): void {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) window.webContents.send(channel, payload)
  }
}

export function registerIpc(ctx: IpcContext): void {
  const wrap = <T extends unknown[], R>(fn: (...args: T) => Promise<R> | R) => {
    return async (_event: Electron.IpcMainInvokeEvent, ...args: T): Promise<R> => {
      return await fn(...args)
    }
  }

  ipcMain.handle(
    'app:info',
    wrap(async () => ({
      version: app.getVersion(),
      platform: process.platform,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      robloxProtocolRegistered: await ctx.launcher.isProtocolRegistered(),
      multiInstanceActive: ctx.mutex.active,
      localApiRunning: ctx.api.running,
      localApiPort: ctx.api.port
    }))
  )

  ipcMain.handle(
    'app:openExternal',
    wrap(async (url: string) => {
      const parsed = new URL(url)
      const host = parsed.hostname.toLowerCase()
      if (
        parsed.protocol !== 'https:' ||
        !(host === 'roblox.com' || host.endsWith('.roblox.com'))
      ) {
        throw new Error('Only Roblox HTTPS links can be opened')
      }
      await shell.openExternal(parsed.toString())
    })
  )

  ipcMain.handle(
    'app:setThemeSource',
    wrap((theme: Settings['theme']) => {
      nativeTheme.themeSource = theme
    })
  )

  ipcMain.handle(
    'app:copyText',
    wrap(async (text: string) => {
      await clipboard.writeText(String(text).slice(0, 100_000))
    })
  )

  ipcMain.handle(
    'app:touch',
    wrap(() => {
      ctx.touch()
    })
  )

  ipcMain.handle('vault:status', wrap(() => ({ ...ctx.vault.status(), autoLockMinutes: getSettings().autoLockMinutes })))

  ipcMain.handle(
    'vault:create',
    wrap(async (request: CreateVaultRequest) => {
      const status = await ctx.vault.create(request.password, request.remember)
      patchSettings({ rememberDevice: request.remember })
      broadcast('vault:changed')
      return { ...status, autoLockMinutes: getSettings().autoLockMinutes }
    })
  )

  ipcMain.handle(
    'vault:unlock',
    wrap(async (request: UnlockRequest) => {
      const status = request.useDevice ? await ctx.vault.unlockWithDevice() : await ctx.vault.unlock(request.password ?? '')
      broadcast('accounts:changed')
      broadcast('vault:changed')
      return { ...status, autoLockMinutes: getSettings().autoLockMinutes }
    })
  )

  ipcMain.handle(
    'vault:lock',
    wrap(() => {
      const status = ctx.vault.lock('Locked manually')
      return { ...status, autoLockMinutes: getSettings().autoLockMinutes }
    })
  )

  ipcMain.handle(
    'vault:changePassword',
    wrap(async (current: string, next: string) => {
      const status = await ctx.vault.changePassword(current, next)
      return { ...status, autoLockMinutes: getSettings().autoLockMinutes }
    })
  )

  ipcMain.handle(
    'vault:forgetDevice',
    wrap(() => {
      const status = ctx.vault.forgetDevice()
      patchSettings({ rememberDevice: false })
      return { ...status, autoLockMinutes: getSettings().autoLockMinutes }
    })
  )

  ipcMain.handle(
    'vault:reset',
    wrap((confirm: boolean) => {
      if (!confirm) throw new Error('Vault reset needs explicit confirmation')
      const status = ctx.vault.reset()
      patchSettings({ rememberDevice: false })
      broadcast('accounts:changed')
      return { ...status, autoLockMinutes: getSettings().autoLockMinutes }
    })
  )

  ipcMain.handle('accounts:list', wrap(() => ctx.accounts.list()))
  ipcMain.handle('accounts:groups', wrap(() => ctx.accounts.groups()))

  ipcMain.handle(
    'accounts:add',
    wrap(async (input: AccountInput) => {
      const account = await ctx.accounts.add(input.cookie, {
        alias: input.alias,
        groupId: input.groupId,
        tags: input.tags,
        description: input.description
      })
      broadcast('accounts:changed')
      return account
    })
  )

  ipcMain.handle(
    'accounts:addMany',
    wrap(async (cookies: string[]) => {
      const result = await ctx.accounts.addMany(cookies)
      broadcast('accounts:changed')
      return result
    })
  )

  ipcMain.handle(
    'accounts:login',
    wrap(async (request: LoginRequest) => {
      const account = await ctx.login.open(ctx.mainWindow())
      if (!account) return null

      try {
        const saved = await ctx.accounts.add(account.cookie, {
          alias: request.alias,
          groupId: request.groupId,
          password: request.savePassword ? account.password || undefined : undefined
        })
        broadcast('accounts:changed')
        return saved
      } catch (error) {
        recordActivity('error', `Sign-in failed after login: ${(error as Error).message}`)
        throw error
      }
    })
  )

  ipcMain.handle(
    'accounts:cancelLogin',
    wrap(() => {
      ctx.login.cancel()
    })
  )

  ipcMain.handle(
    'accounts:patch',
    wrap((id: string, patch: AccountPatch) => {
      const account = ctx.accounts.patch(id, patch)
      broadcast('accounts:changed')
      return account
    })
  )

  ipcMain.handle(
    'accounts:remove',
    wrap((ids: string[]) => {
      ctx.accounts.remove(ids)
      broadcast('accounts:changed')
    })
  )

  ipcMain.handle(
    'accounts:validate',
    wrap(async (ids: string[]) => {
      const accounts = await ctx.accounts.validate(ids)
      broadcast('accounts:changed')
      return accounts
    })
  )

  ipcMain.handle(
    'accounts:refreshCookies',
    wrap(async (ids: string[]) => {
      const accounts = await ctx.accounts.refreshCookies(ids)
      broadcast('accounts:changed')
      return accounts
    })
  )

  ipcMain.handle(
    'accounts:copyCookie',
    wrap(async (id: string, acknowledge: boolean) => {
      if (!acknowledge) throw new Error('Copying a cookie needs explicit confirmation')
      const record = ctx.accounts.record(id)
      await clipboard.writeText(record.cookie)
      recordActivity('warn', `Copied .ROBLOSECURITY for @${record.username}`, record.username)
      setTimeout(async () => {
        const current = await clipboard.readText()
        if (current === record.cookie) await clipboard.clear()
      }, 60_000)
    })
  )

  ipcMain.handle(
    'accounts:copyPassword',
    wrap(async (id: string, acknowledge: boolean) => {
      if (!acknowledge) throw new Error('Copying a password needs explicit confirmation')
      const record = ctx.accounts.record(id)
      if (!record.password) throw new Error('No password is saved for this account')
      await clipboard.writeText(record.password)
      recordActivity('warn', `Copied saved password for @${record.username}`, record.username)
      setTimeout(async () => {
        const current = await clipboard.readText()
        if (current === record.password) await clipboard.clear()
      }, 60_000)
    })
  )

  ipcMain.handle(
    'accounts:setPassword',
    wrap((id: string, password: string) => {
      const account = ctx.accounts.setPassword(id, password)
      broadcast('accounts:changed')
      return account
    })
  )

  ipcMain.handle(
    'accounts:clearPassword',
    wrap((id: string) => {
      const account = ctx.accounts.clearPassword(id)
      broadcast('accounts:changed')
      return account
    })
  )

  ipcMain.handle(
    'accounts:importPasswords',
    wrap((text: string) => {
      const result = ctx.accounts.importPasswords(text)
      broadcast('accounts:changed')
      return result
    })
  )

  ipcMain.handle(
    'accounts:clearPasswords',
    wrap(() => {
      const cleared = ctx.accounts.clearPasswords()
      broadcast('accounts:changed')
      recordActivity('warn', `Removed ${cleared} saved password(s)`)
      return cleared
    })
  )

  ipcMain.handle(
    'accounts:ensureAvatar',
    wrap(async (id: string) => {
      const account = await ctx.accounts.ensureAvatar(id)
      return account
    })
  )

  ipcMain.handle(
    'accounts:createGroup',
    wrap((name: string) => {
      const group = ctx.accounts.createGroup(name)
      broadcast('accounts:changed')
      return group
    })
  )

  ipcMain.handle(
    'accounts:renameGroup',
    wrap((id: string, name: string) => {
      const group = ctx.accounts.renameGroup(id, name)
      broadcast('accounts:changed')
      return group
    })
  )

  ipcMain.handle(
    'accounts:deleteGroup',
    wrap((id: string) => {
      ctx.accounts.deleteGroup(id)
      broadcast('accounts:changed')
    })
  )

  ipcMain.handle(
    'accounts:reorderGroups',
    wrap((ids: string[]) => {
      const groups = ctx.accounts.reorderGroups(ids)
      broadcast('accounts:changed')
      return groups
    })
  )

  ipcMain.handle(
    'accounts:reorder',
    wrap((ids: string[]) => {
      const accounts = ctx.accounts.reorder(ids)
      broadcast('accounts:changed')
      return accounts
    })
  )

  ipcMain.handle(
    'roblox:launch',
    wrap(async (request: LaunchRequest) => {
      const results = await ctx.launcher.launch(request)
      const placeId = results.find((result) => result.ok && result.placeId)?.placeId ?? request.placeId
      if (results.some((result) => result.ok) && /^\d{3,20}$/.test(placeId)) {
        patchSettings({ lastPlaceId: placeId })
        try {
          const game = await fetchGameInfo(placeId)
          rememberGame(placeId, game?.name ?? `Place ${placeId}`, game?.thumbnail ?? null)
        } catch {
          rememberGame(placeId, `Place ${placeId}`, null)
        }
      }
      broadcast('accounts:changed')
      return results
    })
  )

  ipcMain.handle(
    'roblox:resolveTarget',
    wrap(async (input: string) => ctx.launcher.resolveTarget(input))
  )

  ipcMain.handle(
    'roblox:servers',
    wrap(async (placeId: string) => {
      const account = ctx.accounts.list().find((item) => item.status === 'valid') ?? ctx.accounts.list()[0]
      if (!account) throw new Error('Add an account first — the server list needs a session')
      return fetchServers(ctx.accounts.sessionFor(account.id), placeId)
    })
  )

  ipcMain.handle(
    'roblox:game',
    wrap(async (placeId: string) => fetchGameInfo(placeId))
  )

  ipcMain.handle(
    'roblox:searchGames',
    wrap(async (query: string) => searchGames(query))
  )

  ipcMain.handle(
    'roblox:kill',
    wrap(async (accountId: string) => {
      await ctx.launcher.kill(accountId)
      broadcast('accounts:changed')
    })
  )

  ipcMain.handle(
    'roblox:openBrowser',
    wrap(async (accountId: string) => {
      await ctx.browser.open(accountId)
    })
  )

  ipcMain.handle(
    'roblox:copyJoinLink',
    wrap(async (accountId: string, placeId: string, jobId: string) => {
      if (!getSettings().devMode) throw new Error('Enable Developer Mode in Settings first')
      await ctx.launcher.copyJoinLink(accountId, placeId, jobId)
    })
  )

  ipcMain.handle('roblox:running', wrap(() => ctx.tracker.current()))

  ipcMain.handle('settings:get', wrap(() => getSettings()))

  ipcMain.handle(
    'settings:patch',
    wrap(async (patch: Partial<Settings>) => {
      const previous = getSettings()
      const next = patchSettings(patch)
      if (typeof patch.rememberDevice === 'boolean' && patch.rememberDevice !== previous.rememberDevice) {
        try {
          await ctx.vault.setRemember(patch.rememberDevice)
        } catch (error) {
          recordActivity('warn', `Could not update device unlock: ${(error as Error).message}`)
        }
      }
      if (
        patch.localApiEnabled !== previous.localApiEnabled ||
        patch.localApiPort !== previous.localApiPort
      ) {
        void ctx.api.restart().then(() => broadcast('app:info'))
      }
      nativeTheme.themeSource = next.theme
      ctx.applySettings()
      broadcast('settings:changed', next)
      return next
    })
  )

  ipcMain.handle(
    'settings:regenerateApiToken',
    wrap(() => {
      const token = randomToken(32)
      ctx.vault.setApiToken(token)
      recordActivity('warn', 'Local API token regenerated')
      return token
    })
  )

  ipcMain.handle('settings:getApiToken', wrap(() => ctx.vault.getApiToken()))

  ipcMain.handle('activity:list', wrap(() => getActivity()))
  ipcMain.handle(
    'activity:clear',
    wrap(() => {
      clearActivity()
    })
  )

  ipcMain.handle(
    'backup:fileDialog',
    wrap(async (mode: 'open' | 'save') => {
      if (mode === 'open') {
        const result = await dialog.showOpenDialog({
          title: 'Select an AltDeck backup',
          filters: [{ name: 'AltDeck vault', extensions: ['altdeck', 'vault'] }],
          properties: ['openFile']
        })
        return result.canceled ? null : (result.filePaths[0] ?? null)
      }
      const result = await dialog.showSaveDialog({
        title: 'Save encrypted backup',
        defaultPath: `altdeck-backup-${new Date().toISOString().slice(0, 10)}.altdeck`,
        filters: [{ name: 'AltDeck vault', extensions: ['altdeck'] }]
      })
      return result.canceled ? null : (result.filePath ?? null)
    })
  )

  ipcMain.handle(
    'backup:exportEncrypted',
    wrap((destination: string) => {
      ctx.vault.exportEncrypted(destination)
    })
  )

  ipcMain.handle(
    'backup:importEncrypted',
    wrap(async (source: string, password: string) => {
      const result = await ctx.vault.importEncrypted(source, password)
      broadcast('accounts:changed')
      return result
    })
  )

  ipcMain.handle(
    'backup:exportPlaintext',
    wrap(async (confirm: boolean) => {
      if (!confirm) throw new Error('Plaintext export needs explicit confirmation')
      const result = await dialog.showSaveDialog({
        title: 'Export plaintext (dangerous)',
        defaultPath: `altdeck-plaintext-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }]
      })
      if (result.canceled || !result.filePath) return { accounts: 0 }
      const data = ctx.vault.exportPlaintext()
      writeFileSync(result.filePath, data.json, { encoding: 'utf8', mode: 0o600 })
      return { accounts: data.count }
    })
  )
}

export function disposeIpc(): void {
  for (const channel of [
    'app:info',
    'app:openExternal',
    'app:setThemeSource',
    'app:copyText',
    'app:touch',
    'vault:status',
    'vault:create',
    'vault:unlock',
    'vault:lock',
    'vault:changePassword',
    'vault:forgetDevice',
    'vault:reset',
    'accounts:list',
    'accounts:groups',
    'accounts:add',
    'accounts:addMany',
    'accounts:login',
    'accounts:cancelLogin',
    'accounts:patch',
    'accounts:remove',
    'accounts:validate',
    'accounts:refreshCookies',
    'accounts:copyCookie',
    'accounts:copyPassword',
    'accounts:setPassword',
    'accounts:clearPassword',
    'accounts:importPasswords',
    'accounts:clearPasswords',
    'accounts:ensureAvatar',
    'accounts:createGroup',
    'accounts:renameGroup',
    'accounts:deleteGroup',
    'accounts:reorderGroups',
    'accounts:reorder',
    'roblox:launch',
    'roblox:resolveTarget',
    'roblox:openBrowser',
    'roblox:servers',
    'roblox:kill',
    'roblox:copyJoinLink',
    'roblox:running',
    'settings:get',
    'settings:patch',
    'settings:regenerateApiToken',
    'settings:getApiToken',
    'activity:list',
    'activity:clear',
    'backup:fileDialog',
    'backup:exportEncrypted',
    'backup:importEncrypted',
    'backup:exportPlaintext'
  ]) {
    ipcMain.removeHandler(channel)
  }
}
