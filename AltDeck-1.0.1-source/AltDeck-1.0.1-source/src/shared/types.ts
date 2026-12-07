/**
 * Shared contracts between the main process (trusted, holds secrets) and the
 * renderer (untrusted UI, never receives cookies or passwords).
 */

export type AccountStatus = 'valid' | 'expired' | 'unknown' | 'refreshing'

/** Safe account projection. Deliberately contains no cookie / password. */
export interface AccountView {
  id: string
  userId: number
  username: string
  displayName: string
  alias: string
  description: string
  groupId: string
  tags: string[]
  pinned: boolean
  order: number
  createdAt: string
  lastUsedAt: string | null
  lastValidatedAt: string | null
  lastRefreshAt: string | null
  status: AccountStatus
  avatarUrl: string | null
  hasPassword: boolean
  passwordUpdatedAt: string | null
  running: boolean
  pid: number | null
}

export interface GroupView {
  id: string
  name: string
  color: string
  order: number
}

export interface AccountInput {
  cookie: string
  alias?: string
  groupId?: string
  tags?: string[]
  description?: string
}

export interface LoginRequest {
  alias?: string
  groupId?: string
  savePassword?: boolean
}

export interface AccountPatch {
  alias?: string
  description?: string
  groupId?: string
  tags?: string[]
  pinned?: boolean
  order?: number
}

export interface LaunchRequest {
  accountIds: string[]
  placeId: string
  jobId?: string
  followUserId?: string
  /** When true the jobId field is treated as a private-server link or access code. */
  vip?: boolean
  /** Optional delay between launches for batch launching. */
  staggerMs?: number
}

export interface LaunchResult {
  accountId: string
  username: string
  ok: boolean
  message: string
  /** The Place ID actually used (useful when a share link supplied it). */
  placeId?: string
}

/** A pasted destination resolved to a launchable place/server. */
export interface ResolvedTarget {
  placeId: string
  linkCode: string
  gameName: string
}

export interface ServerInfo {
  id: string
  playing: number
  maxPlayers: number
  ping: number | null
  fps: number | null
}

export interface GameInfo {
  placeId: number
  name: string
  creator: string
  playing: number
  thumbnail: string | null
}

export interface RecentGame {
  placeId: string
  name: string
  icon: string | null
  lastPlayedAt: string
}

export interface ActivityEvent {
  id: string
  at: string
  level: 'info' | 'warn' | 'error'
  message: string
  account?: string
}

export interface Settings {
  theme: 'system' | 'dark' | 'light'
  accent: string
  compactMode: boolean
  multiInstance: boolean
  autoClosePrevious: boolean
  shuffleJobId: boolean
  autoRefreshCookies: boolean
  refreshAfterDays: number
  autoLockMinutes: number
  rememberDevice: boolean
  savePasswords: boolean
  devMode: boolean
  confirmDangerous: boolean
  launchStaggerMs: number
  lastPlaceId: string
  recentGames: RecentGame[]
  favoriteGames: RecentGame[]
  localApiEnabled: boolean
  localApiPort: number
  localApiAllowLaunch: boolean
}

export interface VaultStatus {
  exists: boolean
  unlocked: boolean
  rememberAvailable: boolean
  remembered: boolean
  autoLockMinutes: number
  accountCount: number
  lockedReason: string | null
}

export interface AppInfo {
  version: string
  platform: string
  electron: string
  chrome: string
  node: string
  robloxProtocolRegistered: boolean
  multiInstanceActive: boolean
  localApiRunning: boolean
  localApiPort: number
}

export interface CreateVaultRequest {
  password: string
  remember: boolean
}

export interface UnlockRequest {
  password?: string
  useDevice?: boolean
}

export interface AccountUtilityResult {
  ok: boolean
  message: string
}

export interface PasswordImportResult {
  updated: number
  notFound: string[]
  invalid: number
}

/** IPC channel surface exposed through the preload bridge. */
export interface BridgeApi {
  app: {
    info(): Promise<AppInfo>
    openExternal(url: string): Promise<void>
    copyText(text: string): Promise<void>
    touch(): Promise<void>
    setThemeSource(theme: Settings['theme']): Promise<void>
  }
  vault: {
    status(): Promise<VaultStatus>
    create(req: CreateVaultRequest): Promise<VaultStatus>
    unlock(req: UnlockRequest): Promise<VaultStatus>
    lock(): Promise<VaultStatus>
    changePassword(current: string, next: string): Promise<VaultStatus>
    forgetDevice(): Promise<VaultStatus>
    reset(confirm: boolean): Promise<VaultStatus>
  }
  accounts: {
    list(): Promise<AccountView[]>
    groups(): Promise<GroupView[]>
    add(input: AccountInput): Promise<AccountView>
    login(request: LoginRequest): Promise<AccountView | null>
    cancelLogin(): Promise<void>
    addMany(cookies: string[]): Promise<{ added: AccountView[]; failed: { cookie: string; error: string }[] }>
    patch(id: string, patch: AccountPatch): Promise<AccountView>
    remove(ids: string[]): Promise<void>
    validate(ids: string[]): Promise<AccountView[]>
    refreshCookies(ids: string[]): Promise<AccountView[]>
    copyCookie(id: string, acknowledge: boolean): Promise<void>
    copyPassword(id: string, acknowledge: boolean): Promise<void>
    setPassword(id: string, password: string): Promise<AccountView>
    clearPassword(id: string): Promise<AccountView>
    importPasswords(text: string): Promise<PasswordImportResult>
    clearPasswords(): Promise<number>
    ensureAvatar(id: string): Promise<AccountView>
    createGroup(name: string): Promise<GroupView>
    renameGroup(id: string, name: string): Promise<GroupView>
    deleteGroup(id: string): Promise<void>
    reorderGroups(ids: string[]): Promise<GroupView[]>
    reorder(ids: string[]): Promise<AccountView[]>
  }
  roblox: {
    launch(req: LaunchRequest): Promise<LaunchResult[]>
    resolveTarget(input: string): Promise<ResolvedTarget>
    openBrowser(accountId: string): Promise<void>
    servers(placeId: string): Promise<ServerInfo[]>
    game(placeId: string): Promise<GameInfo | null>
    searchGames(query: string): Promise<GameInfo[]>
    kill(accountId: string): Promise<void>
    copyJoinLink(accountId: string, placeId: string, jobId: string): Promise<void>
    running(): Promise<Record<string, number>>
  }
  settings: {
    get(): Promise<Settings>
    patch(patch: Partial<Settings>): Promise<Settings>
    regenerateApiToken(): Promise<string>
    getApiToken(): Promise<string>
  }
  activity: {
    list(): Promise<ActivityEvent[]>
    clear(): Promise<void>
  }
  backup: {
    exportEncrypted(destination: string): Promise<void>
    importEncrypted(source: string, password: string): Promise<{ accounts: number; groups: number }>
    exportPlaintext(confirm: boolean): Promise<{ accounts: number }>
    fileDialog(mode: 'open' | 'save'): Promise<string | null>
  }
  events: {
    onAccountsChanged(cb: () => void): () => void
    onRunningChanged(cb: (running: Record<string, number>) => void): () => void
    onActivity(cb: (event: ActivityEvent) => void): () => void
    onVaultLocked(cb: (reason: string) => void): () => void
  }
}
