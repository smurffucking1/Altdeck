import { contextBridge, ipcRenderer } from 'electron'
import type { BridgeApi } from '../shared/types'

const invoke = <T>(channel: string, ...args: unknown[]): Promise<T> =>
  ipcRenderer.invoke(channel, ...args) as Promise<T>

const subscribe = <T>(channel: string, callback: (payload: T) => void): (() => void) => {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: BridgeApi = {
  app: {
    info: () => invoke('app:info'),
    openExternal: (url) => invoke('app:openExternal', url),
    copyText: (text) => invoke('app:copyText', text),
    touch: () => invoke('app:touch'),
    setThemeSource: (theme) => invoke('app:setThemeSource', theme)
  },
  vault: {
    status: () => invoke('vault:status'),
    create: (request) => invoke('vault:create', request),
    unlock: (request) => invoke('vault:unlock', request),
    lock: () => invoke('vault:lock'),
    changePassword: (current, next) => invoke('vault:changePassword', current, next),
    forgetDevice: () => invoke('vault:forgetDevice'),
    reset: (confirm) => invoke('vault:reset', confirm)
  },
  accounts: {
    list: () => invoke('accounts:list'),
    groups: () => invoke('accounts:groups'),
    add: (input) => invoke('accounts:add', input),
    login: (request) => invoke('accounts:login', request),
    cancelLogin: () => invoke('accounts:cancelLogin'),
    addMany: (cookies) => invoke('accounts:addMany', cookies),
    patch: (id, patch) => invoke('accounts:patch', id, patch),
    remove: (ids) => invoke('accounts:remove', ids),
    validate: (ids) => invoke('accounts:validate', ids),
    refreshCookies: (ids) => invoke('accounts:refreshCookies', ids),
    copyCookie: (id, acknowledge) => invoke('accounts:copyCookie', id, acknowledge),
    copyPassword: (id, acknowledge) => invoke('accounts:copyPassword', id, acknowledge),
    setPassword: (id, password) => invoke('accounts:setPassword', id, password),
    clearPassword: (id) => invoke('accounts:clearPassword', id),
    importPasswords: (text) => invoke('accounts:importPasswords', text),
    clearPasswords: () => invoke('accounts:clearPasswords'),
    ensureAvatar: (id) => invoke('accounts:ensureAvatar', id),
    createGroup: (name) => invoke('accounts:createGroup', name),
    renameGroup: (id, name) => invoke('accounts:renameGroup', id, name),
    deleteGroup: (id) => invoke('accounts:deleteGroup', id),
    reorderGroups: (ids) => invoke('accounts:reorderGroups', ids),
    reorder: (ids) => invoke('accounts:reorder', ids)
  },
  roblox: {
    launch: (request) => invoke('roblox:launch', request),
    resolveTarget: (input) => invoke('roblox:resolveTarget', input),
    openBrowser: (accountId) => invoke('roblox:openBrowser', accountId),
    servers: (placeId) => invoke('roblox:servers', placeId),
    game: (placeId) => invoke('roblox:game', placeId),
    searchGames: (query) => invoke('roblox:searchGames', query),
    kill: (accountId) => invoke('roblox:kill', accountId),
    copyJoinLink: (accountId, placeId, jobId) => invoke('roblox:copyJoinLink', accountId, placeId, jobId),
    running: () => invoke('roblox:running')
  },
  settings: {
    get: () => invoke('settings:get'),
    patch: (patch) => invoke('settings:patch', patch),
    regenerateApiToken: () => invoke('settings:regenerateApiToken'),
    getApiToken: () => invoke('settings:getApiToken')
  },
  activity: {
    list: () => invoke('activity:list'),
    clear: () => invoke('activity:clear')
  },
  backup: {
    exportEncrypted: (destination) => invoke('backup:exportEncrypted', destination),
    importEncrypted: (source, password) => invoke('backup:importEncrypted', source, password),
    exportPlaintext: (confirm) => invoke('backup:exportPlaintext', confirm),
    fileDialog: (mode) => invoke('backup:fileDialog', mode)
  },
  events: {
    onAccountsChanged: (callback) => subscribe('accounts:changed', callback),
    onRunningChanged: (callback) => subscribe('running:changed', callback),
    onActivity: (callback) => subscribe('activity:new', callback),
    onVaultLocked: (callback) => subscribe('vault:locked', callback)
  }
}

contextBridge.exposeInMainWorld('altdeck', api)
