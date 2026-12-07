import { randomUUID } from 'node:crypto'
import type { AccountPatch, AccountView, GroupView, LaunchResult, PasswordImportResult } from '../../shared/types'
import { recordActivity } from '../logger'
import { avatarUrlFor, RobloxSession } from './http'
import { newTrackerId, type AccountRecord, type GroupRecord, type Vault } from '../store/vault'
import type { RobloxProcessTracker } from './processes'
import { GROUP_COLORS } from '../store/vault'

export interface AddResult {
  added: AccountView[]
  failed: { cookie: string; error: string }[]
}

export function normalizeCookie(raw: string): string {
  let value = raw.trim()
  if (/^cookie\s*:/i.test(value)) value = value.replace(/^cookie\s*:/i, '').trim()
  if (value.startsWith('.ROBLOSECURITY=')) value = value.slice('.ROBLOSECURITY='.length)
  value = value.replace(/^["']|["']$/g, '').trim()
  if (value.includes(';')) value = value.split(';')[0]!.trim()
  return value
}

export function splitCookieBlob(text: string): string[] {
  const found = new Set<string>()
  const chunks = text.split(/[\r\n]+/)
  for (const chunk of chunks) {
    const line = chunk.trim()
    if (!line || line.startsWith('#')) continue
    // A line may contain multiple cookie values separated by whitespace.
    for (const part of line.split(/\s+/)) {
      const cookie = normalizeCookie(part)
      if (cookie.length >= 50) found.add(cookie)
    }
  }
  return [...found]
}

export class AccountsService {
  constructor(
    private readonly vault: Vault,
    private readonly tracker: RobloxProcessTracker
  ) {}

  private runningMap(): Record<string, number> {
    return this.tracker.current()
  }

  toView(record: AccountRecord): AccountView {
    const running = this.runningMap()[record.browserTrackerId] ?? null
    return {
      id: record.id,
      userId: record.userId,
      username: record.username,
      displayName: record.displayName,
      alias: record.alias,
      description: record.description,
      groupId: record.groupId,
      tags: record.tags,
      pinned: record.pinned,
      order: record.order,
      createdAt: record.createdAt,
      lastUsedAt: record.lastUsedAt,
      lastValidatedAt: record.lastValidatedAt,
      lastRefreshAt: record.lastRefreshAt,
      status: record.status,
      avatarUrl: record.avatarUrl,
      hasPassword: !!record.password,
      passwordUpdatedAt: record.password ? record.passwordUpdatedAt ?? null : null,
      running: running !== null,
      pid: running
    }
  }

  list(): AccountView[] {
    return [...this.vault.document.accounts]
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order)
      .map((record) => this.toView(record))
  }

  groups(): GroupView[] {
    return [...this.vault.document.groups].sort((a, b) => a.order - b.order).map((group) => ({ ...group }))
  }

  record(id: string): AccountRecord {
    const record = this.vault.document.accounts.find((account) => account.id === id)
    if (!record) throw new Error('Account not found')
    return record
  }

  private session(record: AccountRecord): RobloxSession {
    return new RobloxSession({
      cookie: record.cookie,
      onCookie: (cookie) => {
        if (record.cookie === cookie) return
        record.cookie = cookie
        this.vault.save()
      }
    })
  }

  sessionFor(id: string): RobloxSession {
    return this.session(this.record(id))
  }

  private async hydrate(record: AccountRecord): Promise<AccountRecord> {
    const user = await this.session(record).validate()
    record.userId = user.id
    record.username = user.name
    record.displayName = user.displayName
    record.lastValidatedAt = new Date().toISOString()
    record.status = 'valid'
    if (!record.avatarUrl) record.avatarUrl = await avatarUrlFor(user.id)
    return record
  }

  async add(
    cookie: string,
    options: {
      alias?: string
      groupId?: string
      tags?: string[]
      description?: string
      password?: string
    } = {}
  ): Promise<AccountView> {
    const value = normalizeCookie(cookie)
    if (value.length < 50) throw new Error('That does not look like a .ROBLOSECURITY cookie')

    const existingCookie = this.vault.document.accounts.find((account) => account.cookie === value)
    if (existingCookie) {
      if (options.password) existingCookie.password = options.password
      existingCookie.lastValidatedAt = new Date().toISOString()
      existingCookie.status = 'valid'
      this.vault.save()
      return this.toView(existingCookie)
    }

    const probe: AccountRecord = {
      id: randomUUID(),
      userId: 0,
      username: '',
      displayName: '',
      alias: options.alias ?? '',
      description: options.description ?? '',
      groupId: options.groupId ?? this.vault.document.groups[0]!.id,
      tags: (options.tags ?? []).slice(0, 8),
      pinned: false,
      order: this.vault.document.accounts.length,
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
      lastValidatedAt: null,
      lastRefreshAt: null,
      status: 'unknown',
      avatarUrl: null,
      cookie: value,
      password: options.password ?? '',
      passwordUpdatedAt: options.password ? new Date().toISOString() : null,
      browserTrackerId: newTrackerId()
    }

    await this.hydrate(probe)

    const existingAccount = this.vault.document.accounts.find(
      (account) => account.userId === probe.userId
    )
    if (existingAccount) {
      // Re-signing in should refresh the session, not create a duplicate.
      existingAccount.cookie = probe.cookie
      existingAccount.username = probe.username
      existingAccount.displayName = probe.displayName
      existingAccount.status = 'valid'
      existingAccount.lastValidatedAt = probe.lastValidatedAt
      if (!existingAccount.avatarUrl) existingAccount.avatarUrl = probe.avatarUrl
      if (options.password) {
        existingAccount.password = options.password
        existingAccount.passwordUpdatedAt = new Date().toISOString()
      }
      this.vault.save()
      recordActivity('info', `Refreshed session for @${probe.username}`, probe.username)
      return this.toView(existingAccount)
    }

    this.vault.document.accounts.push(probe)
    this.vault.save()
    recordActivity('info', `Added @${probe.username}`, probe.username)
    return this.toView(probe)
  }

  async addMany(cookies: string[]): Promise<AddResult> {
    const result: AddResult = { added: [], failed: [] }
    const seen = new Set<string>()
    for (const cookie of cookies.slice(0, 200)) {
      if (seen.has(cookie)) continue
      seen.add(cookie)
      try {
        result.added.push(await this.add(cookie))
      } catch (error) {
        result.failed.push({ cookie, error: (error as Error).message })
      }
    }
    return result
  }

  patch(id: string, patch: AccountPatch): AccountView {
    const record = this.record(id)
    if (typeof patch.alias === 'string') record.alias = patch.alias.slice(0, 50)
    if (typeof patch.description === 'string') record.description = patch.description.slice(0, 2000)
    if (typeof patch.groupId === 'string') {
      if (!this.vault.document.groups.some((group) => group.id === patch.groupId)) throw new Error('Unknown group')
      record.groupId = patch.groupId
    }
    if (Array.isArray(patch.tags)) {
      record.tags = [...new Set(patch.tags.map((tag) => tag.trim().slice(0, 24)).filter(Boolean))].slice(0, 8)
    }
    if (typeof patch.pinned === 'boolean') record.pinned = patch.pinned
    if (typeof patch.order === 'number' && Number.isFinite(patch.order)) record.order = patch.order
    this.vault.save()
    return this.toView(record)
  }

  remove(ids: string[]): void {
    const before = this.vault.document.accounts.length
    this.vault.document.accounts = this.vault.document.accounts.filter(
      (account) => !ids.includes(account.id)
    )
    this.vault.document.accounts.forEach((account, index) => (account.order = index))
    this.vault.save()
    recordActivity('info', `Removed ${before - this.vault.document.accounts.length} account(s)`)
  }

  async validate(ids: string[]): Promise<AccountView[]> {
    const updated: AccountView[] = []
    for (const id of ids) {
      const record = this.record(id)
      try {
        await this.hydrate(record)
      } catch (error) {
        record.status = 'expired'
        record.lastValidatedAt = new Date().toISOString()
        recordActivity('warn', `@${record.username}: ${(error as Error).message}`, record.username)
      }
      updated.push(this.toView(record))
      this.vault.save()
    }
    return updated
  }

  async refreshCookies(ids: string[]): Promise<AccountView[]> {
    const updated: AccountView[] = []
    for (const id of ids) {
      const record = this.record(id)
      record.status = 'refreshing'
      try {
        await this.session(record).refreshCookie()
        record.lastRefreshAt = new Date().toISOString()
        record.status = 'valid'
        recordActivity('info', `Rotated cookie for @${record.username}`, record.username)
      } catch (error) {
        record.status = 'expired'
        recordActivity('warn', `Cookie refresh failed for @${record.username}: ${(error as Error).message}`, record.username)
      }
      this.vault.save()
      updated.push(this.toView(record))
    }
    return updated
  }

  async ensureAvatar(id: string): Promise<AccountView> {
    const record = this.record(id)
    if (!record.avatarUrl) {
      record.avatarUrl = await avatarUrlFor(record.userId)
      this.vault.save()
    }
    return this.toView(record)
  }

  createGroup(name: string): GroupView {
    const clean = name.trim().slice(0, 40)
    if (!clean) throw new Error('Group name is required')
    if (this.vault.document.groups.some((group) => group.name.toLowerCase() === clean.toLowerCase())) {
      throw new Error('A group with that name already exists')
    }
    const group: GroupRecord = {
      id: randomUUID(),
      name: clean,
      color: GROUP_COLORS[this.vault.document.groups.length % GROUP_COLORS.length]!,
      order: this.vault.document.groups.length
    }
    this.vault.document.groups.push(group)
    this.vault.save()
    return { ...group }
  }

  renameGroup(id: string, name: string): GroupView {
    const group = this.vault.document.groups.find((item) => item.id === id)
    if (!group) throw new Error('Group not found')
    const clean = name.trim().slice(0, 40)
    if (!clean) throw new Error('Group name is required')
    group.name = clean
    this.vault.save()
    return { ...group }
  }

  deleteGroup(id: string): void {
    if (this.vault.document.groups.length <= 1) throw new Error('Keep at least one group')
    const remaining = this.vault.document.groups.filter((group) => group.id !== id)
    const fallback = remaining[0]!.id
    this.vault.document.groups = remaining
    for (const account of this.vault.document.accounts) {
      if (account.groupId === id) account.groupId = fallback
    }
    this.vault.save()
  }

  reorderGroups(ids: string[]): GroupView[] {
    ids.forEach((id, index) => {
      const group = this.vault.document.groups.find((item) => item.id === id)
      if (group) group.order = index
    })
    this.vault.save()
    return this.groups()
  }

  reorder(ids: string[]): AccountView[] {
    ids.forEach((id, index) => {
      const record = this.vault.document.accounts.find((account) => account.id === id)
      if (record) record.order = index
    })
    this.vault.save()
    return this.list()
  }

  revealCookie(id: string): string {
    return this.record(id).cookie
  }

  updateCookie(id: string, cookie: string): void {
    const record = this.record(id)
    if (record.cookie === cookie) return
    record.cookie = cookie
    this.vault.save()
    recordActivity('info', `Updated session for @${record.username}`, record.username)
  }

  clearPasswords(): number {
    let cleared = 0
    for (const account of this.vault.document.accounts) {
      if (account.password) {
        account.password = ''
        account.passwordUpdatedAt = null
        cleared++
      }
    }
    if (cleared > 0) this.vault.save()
    return cleared
  }

  setPassword(id: string, password: string): AccountView {
    const record = this.record(id)
    const value = String(password)
    if (value.length < 1 || value.length > 2000) {
      throw new Error('Password must be between 1 and 2000 characters')
    }
    record.password = value
    record.passwordUpdatedAt = new Date().toISOString()
    this.vault.save()
    recordActivity('info', `Saved password for @${record.username}`, record.username)
    return this.toView(record)
  }

  clearPassword(id: string): AccountView {
    const record = this.record(id)
    record.password = ''
    record.passwordUpdatedAt = null
    this.vault.save()
    recordActivity('info', `Removed saved password for @${record.username}`, record.username)
    return this.toView(record)
  }

  importPasswords(text: string): PasswordImportResult {
    const lines = String(text).slice(0, 500_000).split(/\r?\n/).slice(0, 1000)
    const now = new Date().toISOString()
    const notFound: string[] = []
    let updated = 0
    let invalid = 0

    for (const line of lines) {
      const raw = line.trim()
      if (!raw || raw.startsWith('#')) continue

      const match = /^([^:,\t|]{1,64})[:,\t|](.+)$/.exec(raw)
      if (!match) {
        invalid++
        continue
      }

      const identifier = match[1]!.trim().replace(/^@/, '').toLowerCase()
      const password = match[2] ?? ''
      if (!identifier || !password || password.length > 2000) {
        invalid++
        continue
      }

      const account = this.vault.document.accounts.find(
        (item) =>
          item.username.toLowerCase() === identifier || item.alias.toLowerCase() === identifier
      )
      if (!account) {
        if (notFound.length < 50 && !notFound.includes(identifier)) notFound.push(identifier)
        continue
      }

      account.password = password
      account.passwordUpdatedAt = now
      updated++
    }

    if (updated > 0) this.vault.save()
    recordActivity('info', `Imported ${updated} saved password(s)`)
    return { updated, notFound, invalid }
  }

  markLaunched(id: string): void {
    const record = this.record(id)
    record.lastUsedAt = new Date().toISOString()
    record.status = 'valid'
    this.vault.save()
  }

  async accountForLaunch(id: string): Promise<{ record: AccountRecord; username: string }> {
    return { record: this.record(id), username: this.record(id).username }
  }

  /** Used by the local API to resolve a username or id. */
  resolve(identifier: string): AccountRecord | null {
    const lower = identifier.toLowerCase().replace(/^@/, '')
    return (
      this.vault.document.accounts.find((account) => account.id === identifier) ??
      this.vault.document.accounts.find((account) => account.username.toLowerCase() === lower) ??
      null
    )
  }

  buildLaunchResult(account: AccountRecord, ok: boolean, message: string): LaunchResult {
    return { accountId: account.id, username: account.username, ok, message }
  }
}
