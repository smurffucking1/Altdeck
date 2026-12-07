import { app, safeStorage } from 'electron'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DEVICE_KEY_FILE, VAULT_FILE } from '../../shared/constants'
import type { AccountStatus, VaultStatus } from '../../shared/types'
import {
  assertSafeKdf,
  buildKdf,
  decryptWithKey,
  deriveKey,
  encryptWithKey,
  parseEnvelope,
  randomToken,
  vaultFingerprint,
  type KdfParams,
  type VaultEnvelope
} from '../crypto'
import { logger, recordActivity } from '../logger'

export interface AccountRecord {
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
  /** Secret. Never leaves the main process except through an explicit reveal. */
  cookie: string
  /** Optional, user-provided. Encrypted with the vault. */
  password: string
  passwordUpdatedAt: string | null
  /** Stable per-account identifier passed to the client as -b. */
  browserTrackerId: string
}

export interface GroupRecord {
  id: string
  name: string
  color: string
  order: number
}

export interface VaultDoc {
  version: 1
  accounts: AccountRecord[]
  groups: GroupRecord[]
  meta: {
    apiToken: string
    createdAt: string
    updatedAt: string
  }
}

interface DeviceKeyFile {
  format: 'altdeck.device'
  version: 1
  fingerprint: string
  wrapped: string
  createdAt: string
}

const GROUP_COLORS = ['#7c5cff', '#22d3ee', '#34d399', '#f59e0b', '#fb7185', '#a78bfa', '#60a5fa', '#f472b6']

function emptyDoc(): VaultDoc {
  const now = new Date().toISOString()
  return {
    version: 1,
    accounts: [],
    groups: [
      { id: randomUUID(), name: 'Main', color: GROUP_COLORS[0]!, order: 0 },
      { id: randomUUID(), name: 'Storage', color: GROUP_COLORS[1]!, order: 1 }
    ],
    meta: { apiToken: '', createdAt: now, updatedAt: now }
  }
}

function newTrackerId(): string {
  const part = () => Math.floor(100000 + Math.random() * 900000).toString()
  return `${part()}${part()}`
}

export { newTrackerId, GROUP_COLORS }

export class Vault {
  private key: Buffer | null = null
  private kdf: KdfParams | null = null
  private doc: VaultDoc | null = null
  private envelopeExists = false
  private savedFingerprint = ''
  private saveTimer: NodeJS.Timeout | null = null
  private lockedReason: string | null = null
  private encryptionAvailable = false

  private readonly vaultPath = join(app.getPath('userData'), VAULT_FILE)
  private readonly devicePath = join(app.getPath('userData'), DEVICE_KEY_FILE)

  onLock: ((reason: string) => void) | null = null

  async init(): Promise<void> {
    this.envelopeExists = existsSync(this.vaultPath)
    this.savedFingerprint = this.readEnvelopeSync()?.kdf.salt ?? ''
    try {
      this.encryptionAvailable = await safeStorage.isAsyncEncryptionAvailable()
    } catch {
      this.encryptionAvailable = false
    }
  }

  private readEnvelopeSync(): VaultEnvelope | null {
    if (!existsSync(this.vaultPath)) return null
    try {
      return parseEnvelope(readFileSync(this.vaultPath, 'utf8'))
    } catch (error) {
      logger.error(`Vault appears corrupted: ${String(error)}`)
      return null
    }
  }

  status(): VaultStatus {
    const rememberedRaw = this.readDeviceKey()
    const remembered =
      !!rememberedRaw &&
      !!this.savedFingerprint &&
      rememberedRaw.fingerprint === vaultFingerprint(this.savedFingerprint)

    return {
      exists: this.envelopeExists,
      unlocked: this.doc !== null,
      rememberAvailable: this.encryptionAvailable,
      remembered,
      autoLockMinutes: 0,
      accountCount: this.doc?.accounts.length ?? 0,
      lockedReason: this.lockedReason
    }
  }

  private readDeviceKey(): DeviceKeyFile | null {
    if (!existsSync(this.devicePath)) return null
    try {
      const parsed = JSON.parse(readFileSync(this.devicePath, 'utf8')) as DeviceKeyFile
      if (parsed.format !== 'altdeck.device' || parsed.version !== 1) return null
      return parsed
    } catch {
      return null
    }
  }

  private async writeDeviceKey(key: Buffer, kdf: KdfParams): Promise<void> {
    if (!this.encryptionAvailable) return
    const wrapped = (await safeStorage.encryptStringAsync(key.toString('base64'))).toString('base64')
    const file: DeviceKeyFile = {
      format: 'altdeck.device',
      version: 1,
      fingerprint: vaultFingerprint(kdf.salt),
      wrapped,
      createdAt: new Date().toISOString()
    }
    writeFileSync(this.devicePath, JSON.stringify(file), { encoding: 'utf8', mode: 0o600 })
  }

  private clearDeviceKey(): void {
    try {
      rmSync(this.devicePath, { force: true })
    } catch {
      /* best effort */
    }
  }

  /** Decrypts the device-wrapped vault key. Returns null when unavailable. */
  private async readDeviceVaultKey(): Promise<Buffer | null> {
    const file = this.readDeviceKey()
    if (!file || !this.encryptionAvailable) return null
    if (!this.savedFingerprint || file.fingerprint !== vaultFingerprint(this.savedFingerprint)) {
      return null
    }
    try {
      const { result } = await safeStorage.decryptStringAsync(Buffer.from(file.wrapped, 'base64'))
      const key = Buffer.from(result, 'base64')
      if (key.length !== 32) return null
      return key
    } catch (error) {
      logger.warn(`Device key could not be unwrapped: ${String(error)}`)
      return null
    }
  }

  async create(password: string, remember: boolean): Promise<VaultStatus> {
    if (this.envelopeExists) throw new Error('A vault already exists')
    const { params } = buildKdf()
    const key = await deriveKey(password, params)
    this.key = key
    this.kdf = params
    this.doc = emptyDoc()
    this.doc.meta.apiToken = ''
    this.envelopeExists = true
    this.savedFingerprint = params.salt

    if (remember) await this.writeDeviceKey(key, params)
    this.persistNow()
    recordActivity('info', 'Vault created')
    return this.status()
  }

  async unlock(password: string): Promise<VaultStatus> {
    const envelope = this.readEnvelopeSync()
    if (!envelope) throw new Error('No vault found')
    const key = await deriveKey(password, envelope.kdf)
    let doc: VaultDoc
    try {
      doc = JSON.parse(decryptWithKey(key, envelope)) as VaultDoc
    } catch {
      throw new Error('Incorrect password')
    }
    this.accept(key, envelope.kdf, doc)
    recordActivity('info', 'Vault unlocked with password')
    return this.status()
  }

  async unlockWithDevice(): Promise<VaultStatus> {
    const envelope = this.readEnvelopeSync()
    if (!envelope) throw new Error('No vault found')
    const key = await this.readDeviceVaultKey()
    if (!key) throw new Error('This device can no longer unlock the vault. Enter your password.')
    let doc: VaultDoc
    try {
      doc = JSON.parse(decryptWithKey(key, envelope)) as VaultDoc
    } catch {
      throw new Error('Stored device key is stale. Enter your password.')
    }
    this.accept(key, envelope.kdf, doc)
    recordActivity('info', 'Vault unlocked with device key')
    return this.status()
  }

  private accept(key: Buffer, kdf: KdfParams, doc: VaultDoc): void {
    this.key = key
    this.kdf = kdf
    this.doc = this.migrate(doc)
    this.envelopeExists = true
    this.savedFingerprint = kdf.salt
    this.lockedReason = null
  }

  private migrate(doc: VaultDoc): VaultDoc {
    const base = emptyDoc()
    if (!doc || doc.version !== 1 || !Array.isArray(doc.accounts)) return base
    const groups = Array.isArray(doc.groups) && doc.groups.length > 0 ? doc.groups : base.groups
    const fallbackGroup = groups[0]!.id
    return {
      version: 1,
      groups,
      accounts: doc.accounts.map((account, index) => ({
        ...account,
        alias: account.alias ?? '',
        description: account.description ?? '',
        tags: Array.isArray(account.tags) ? account.tags.slice(0, 8) : [],
        pinned: !!account.pinned,
        order: Number.isFinite(account.order) ? account.order : index,
        status: account.status ?? 'unknown',
        password: account.password ?? '',
        passwordUpdatedAt: account.password
          ? account.passwordUpdatedAt ?? null
          : null,
        browserTrackerId: account.browserTrackerId || newTrackerId(),
        groupId: groups.some((g) => g.id === account.groupId) ? account.groupId : fallbackGroup
      })),
      meta: {
        apiToken: doc.meta?.apiToken ?? '',
        createdAt: doc.meta?.createdAt ?? new Date().toISOString(),
        updatedAt: doc.meta?.updatedAt ?? new Date().toISOString()
      }
    }
  }

  get document(): VaultDoc {
    if (!this.doc) throw new Error('Vault is locked')
    return this.doc
  }

  get isUnlocked(): boolean {
    return this.doc !== null && this.key !== null
  }

  save(): void {
    if (!this.isUnlocked) return
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null
      try {
        this.persistNow()
      } catch (error) {
        logger.error(`Vault save failed: ${String(error)}`)
      }
    }, 250)
  }

  flush(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    if (this.isUnlocked) {
      try {
        this.persistNow()
      } catch (error) {
        logger.error(`Vault flush failed: ${String(error)}`)
      }
    }
  }

  private persistNow(): void {
    if (!this.doc || !this.key || !this.kdf) throw new Error('Vault is locked')
    this.doc.meta.updatedAt = new Date().toISOString()
    const envelope = encryptWithKey(this.key, JSON.stringify(this.doc), this.kdf)
    mkdirSync(dirname(this.vaultPath), { recursive: true })

    const temp = `${this.vaultPath}.tmp`
    writeFileSync(temp, JSON.stringify(envelope), { encoding: 'utf8', mode: 0o600 })

    if (existsSync(this.vaultPath)) {
      try {
        copyFileSync(this.vaultPath, `${this.vaultPath}.bak`)
      } catch {
        /* best effort */
      }
    }
    renameSync(temp, this.vaultPath)
  }

  lock(reason = 'Locked'): VaultStatus {
    this.flush()
    if (this.key) this.key.fill(0)
    this.key = null
    this.kdf = null
    this.doc = null
    this.lockedReason = reason
    recordActivity('info', `Vault locked (${reason})`)
    this.onLock?.(reason)
    return this.status()
  }

  async changePassword(current: string, next: string): Promise<VaultStatus> {
    if (!this.doc || !this.key) throw new Error('Unlock the vault first')
    const envelope = this.readEnvelopeSync()
    if (!envelope) throw new Error('No vault found')

    const currentKey = await deriveKey(current, envelope.kdf)
    try {
      decryptWithKey(currentKey, envelope)
    } catch {
      throw new Error('Current password is incorrect')
    }

    const { params } = buildKdf()
    const newKey = await deriveKey(next, params)
    const doc = this.doc
    this.key.fill(0)
    this.key = newKey
    this.kdf = params
    this.savedFingerprint = params.salt

    const device = this.readDeviceKey()
    this.persistNow()
    if (device) await this.writeDeviceKey(newKey, params)
    recordActivity('info', 'Vault password changed')
    return this.status()
  }

  async setRemember(remember: boolean): Promise<VaultStatus> {
    if (!this.doc || !this.key || !this.kdf) throw new Error('Unlock the vault first')
    if (remember) {
      if (!this.encryptionAvailable) throw new Error('Windows credential storage is unavailable')
      await this.writeDeviceKey(this.key, this.kdf)
    } else {
      this.clearDeviceKey()
    }
    return this.status()
  }

  forgetDevice(): VaultStatus {
    this.clearDeviceKey()
    return this.status()
  }

  /** Preserve a broken/replaced vault, then let the user start clean. */
  reset(): VaultStatus {
    if (this.doc) this.lock('Vault reset')
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    try {
      if (existsSync(this.vaultPath)) renameSync(this.vaultPath, `${this.vaultPath}.old-${stamp}`)
    } catch (error) {
      logger.error(`Could not preserve old vault: ${String(error)}`)
    }
    this.clearDeviceKey()
    this.envelopeExists = false
    this.savedFingerprint = ''
    this.lockedReason = null
    recordActivity('warn', 'Vault reset — previous file preserved beside the new one')
    return this.status()
  }

  setApiToken(token: string): void {
    this.document.meta.apiToken = token
    this.save()
  }

  getApiToken(): string {
    if (!this.document.meta.apiToken) {
      this.document.meta.apiToken = randomToken(32)
      this.save()
    }
    return this.document.meta.apiToken
  }

  exportEncrypted(destination: string): void {
    this.flush()
    if (!existsSync(this.vaultPath)) throw new Error('No vault to export')
    copyFileSync(this.vaultPath, destination)
    recordActivity('info', 'Encrypted backup exported')
  }

  async importEncrypted(source: string, password: string): Promise<{ accounts: number; groups: number }> {
    if (!this.doc) throw new Error('Unlock the vault first')
    const envelope = parseEnvelope(readFileSync(source, 'utf8'))
    assertSafeKdf(envelope.kdf)
    const key = await deriveKey(password, envelope.kdf)
    let incoming: VaultDoc
    try {
      incoming = JSON.parse(decryptWithKey(key, envelope)) as VaultDoc
    } catch {
      throw new Error('Could not decrypt backup with that password')
    }
    if (!incoming || incoming.version !== 1 || !Array.isArray(incoming.accounts)) {
      throw new Error('Backup is not a valid AltDeck vault')
    }

    const mergedGroups = [...this.doc.groups]
    const incomingGroups = Array.isArray(incoming.groups) ? incoming.groups : []
    for (const group of incomingGroups) {
      if (!mergedGroups.some((g) => g.name.toLowerCase() === group.name.toLowerCase())) {
        mergedGroups.push({ ...group, id: randomUUID(), order: mergedGroups.length })
      }
    }
    const groupByName = new Map(mergedGroups.map((g) => [g.name.toLowerCase(), g.id]))

    let added = 0
    for (const account of incoming.accounts) {
      if (this.doc.accounts.some((a) => a.userId === account.userId)) continue
      const groupId = groupByName.get((incomingGroups.find((g) => g.id === account.groupId)?.name ?? '').toLowerCase())
      this.doc.accounts.push({
        ...account,
        id: randomUUID(),
        groupId: groupId ?? mergedGroups[0]!.id,
        status: 'unknown',
        order: this.doc.accounts.length
      })
      added++
    }

    this.doc.groups = mergedGroups
    this.save()
    recordActivity('info', `Imported ${added} account(s) from encrypted backup`)
    return { accounts: added, groups: mergedGroups.length }
  }

  exportPlaintext(): { count: number; json: string } {
    if (!this.doc) throw new Error('Unlock the vault first')
    const payload = {
      format: 'altdeck.plaintext',
      warning: 'Contains live .ROBLOSECURITY cookies. Delete this file after use.',
      exportedAt: new Date().toISOString(),
      groups: this.doc.groups,
      accounts: this.doc.accounts
    }
    recordActivity('warn', `Plaintext export of ${this.doc.accounts.length} account(s)`)
    return { count: this.doc.accounts.length, json: JSON.stringify(payload, null, 2) }
  }
}
