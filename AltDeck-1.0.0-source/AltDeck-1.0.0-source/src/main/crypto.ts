import { createCipheriv, createDecipheriv, randomBytes, scrypt as scryptCb } from 'node:crypto'
import { promisify } from 'node:util'

const scrypt = promisify(scryptCb) as (
  password: string | Buffer,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number }
) => Promise<Buffer>

export interface KdfParams {
  name: 'scrypt'
  /** CPU/memory cost. */
  N: number
  r: number
  p: number
  salt: string
}

export interface VaultEnvelope {
  format: 'altdeck.vault'
  version: 1
  kdf: KdfParams
  cipher: 'aes-256-gcm'
  iv: string
  tag: string
  data: string
  updatedAt: string
}

const KEY_LEN = 32
const IV_LEN = 12
const SALT_LEN = 16
const TAG_LEN = 16
const MAXMEM = 512 * 1024 * 1024

/** Deliberately strong defaults (~128 MiB, well under a second on modern CPUs). */
export const DEFAULT_KDF = { N: 131072, r: 8, p: 1 }

export function buildKdf(): { params: KdfParams; salt: Buffer } {
  const salt = randomBytes(SALT_LEN)
  return {
    salt,
    params: { name: 'scrypt', ...DEFAULT_KDF, salt: salt.toString('base64') }
  }
}

/** Rejects absurd or downgraded parameters before we spend memory on them. */
export function assertSafeKdf(params: KdfParams): void {
  if (!params || params.name !== 'scrypt') throw new Error('Unsupported key derivation method')
  const { N, r, p, salt } = params
  if (!Number.isInteger(N) || N < 1 << 15 || N > 1 << 20) throw new Error('Unsafe KDF cost')
  if ((N & (N - 1)) !== 0) throw new Error('Invalid KDF cost')
  if (!Number.isInteger(r) || r < 8 || r > 32) throw new Error('Unsafe KDF block size')
  if (!Number.isInteger(p) || p < 1 || p > 8) throw new Error('Unsafe KDF parallelism')
  if (typeof salt !== 'string') throw new Error('Missing KDF salt')
  const saltBytes = Buffer.from(salt, 'base64')
  if (saltBytes.length !== SALT_LEN) throw new Error('Invalid KDF salt')
}

export async function deriveKey(password: string, params: KdfParams): Promise<Buffer> {
  assertSafeKdf(params)
  if (!password || password.length < 8) throw new Error('Password must be at least 8 characters')
  const salt = Buffer.from(params.salt, 'base64')
  const key = await scrypt(password.normalize('NFKC'), salt, KEY_LEN, {
    N: params.N,
    r: params.r,
    p: params.p,
    maxmem: MAXMEM
  })
  return key
}

export function aadFor(params: KdfParams): Buffer {
  return Buffer.from(`altdeck.vault:1:${params.name}:${params.N}:${params.r}:${params.p}:${params.salt}`)
}

export function encryptWithKey(key: Buffer, plaintext: string, params: KdfParams): VaultEnvelope {
  const iv = randomBytes(IV_LEN)
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LEN })
  cipher.setAAD(aadFor(params))
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()

  return {
    format: 'altdeck.vault',
    version: 1,
    kdf: params,
    cipher: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: data.toString('base64'),
    updatedAt: new Date().toISOString()
  }
}

export function decryptWithKey(key: Buffer, envelope: VaultEnvelope): string {
  if (envelope.format !== 'altdeck.vault' || envelope.version !== 1) throw new Error('Unrecognised vault file')
  if (envelope.cipher !== 'aes-256-gcm') throw new Error('Unsupported vault cipher')
  assertSafeKdf(envelope.kdf)

  const iv = Buffer.from(envelope.iv, 'base64')
  const tag = Buffer.from(envelope.tag, 'base64')
  if (iv.length !== IV_LEN || tag.length !== TAG_LEN) throw new Error('Corrupted vault header')

  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_LEN })
  decipher.setAAD(aadFor(envelope.kdf))
  decipher.setAuthTag(tag)

  const plaintext = Buffer.concat([decipher.update(Buffer.from(envelope.data, 'base64')), decipher.final()])
  return plaintext.toString('utf8')
}

export function parseEnvelope(raw: string): VaultEnvelope {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('Vault file is not valid JSON')
  }
  const envelope = parsed as VaultEnvelope
  if (!envelope || envelope.format !== 'altdeck.vault') throw new Error('Not an AltDeck vault')
  assertSafeKdf(envelope.kdf)
  return envelope
}

/** Fingerprint of a salt, used to bind a device key to a specific vault. */
export function vaultFingerprint(salt: string): string {
  return Buffer.from(salt, 'base64').toString('hex').slice(0, 16)
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url')
}
