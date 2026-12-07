import { createCipheriv, randomBytes, scryptSync } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const dataDir = resolve(process.argv[2] ?? '.visual-data')
const password = process.argv[3] ?? 'demo-vault-password'

const N = 131072
const r = 8
const p = 1
const salt = randomBytes(16)
const key = scryptSync(password.normalize('NFKC'), salt, 32, { N, r, p, maxmem: 512 * 1024 * 1024 })
const iv = randomBytes(12)
const kdf = { name: 'scrypt', N, r, p, salt: salt.toString('base64') }
const aad = Buffer.from(`altdeck.vault:1:scrypt:${N}:${r}:${p}:${kdf.salt}`)

const now = Date.now()
const iso = (msAgo) => new Date(now - msAgo).toISOString()
const day = 86_400_000
const tracker = (n) => `${n}${String(100000 + n).slice(-6)}${String(700000 + n).slice(-6)}`.slice(0, 12)

const avatars = {
  1: 'https://tr.rbxcdn.com/30DAY-AvatarHeadshot-310966282D3529E36976BF6B07B1DC90-Png/150/150/AvatarHeadshot/Png/noFilter',
  156: 'https://tr.rbxcdn.com/30DAY-AvatarHeadshot-635A2AA0A87D473B6136800B5B86F761-Png/150/150/AvatarHeadshot/Png/noFilter',
  261: 'https://tr.rbxcdn.com/30DAY-AvatarHeadshot-D21C5BB6E6B8E3D5ECA4B73563934D3C-Png/150/150/AvatarHeadshot/Png/noFilter',
  16: 'https://tr.rbxcdn.com/30DAY-AvatarHeadshot-4DFD3CAFBB2B81962134E5DF0E068619-Png/150/150/AvatarHeadshot/Png/noFilter',
  3: 'https://tr.rbxcdn.com/30DAY-AvatarHeadshot-5D3112D29FE230F31350D3346E66000E-Png/150/150/AvatarHeadshot/Png/noFilter',
  2: 'https://tr.rbxcdn.com/30DAY-AvatarHeadshot-9A3C11044D5172166CEFC75C64ECD14E-Png/150/150/AvatarHeadshot/Png/noFilter'
}

const people = [
  { id: 1, username: 'Roblox', displayName: 'Roblox', alias: 'Main', group: 'g-main', tags: ['main', 'trading'], status: 'valid', pinned: true, used: 2 * 3600_000, note: 'Primary account. Keep this one clean.' },
  { id: 156, username: 'builderman', displayName: 'builderman', alias: 'Builder', group: 'g-main', tags: ['build'], status: 'valid', used: 3 * day, note: '' },
  { id: 261, username: 'Shedletsky', displayName: 'Shedletsky', alias: 'Storage 1', group: 'g-store', tags: ['storage', 'items'], status: 'expired', used: 34 * day, note: 'Holds limiteds. Re-add cookie if it expires.' },
  { id: 16, username: 'John', displayName: 'John', alias: 'Grinder', group: 'g-main', tags: ['farm'], status: 'unknown', used: 9 * day, note: '' },
  { id: 3, username: 'JohnDoe', displayName: 'JohnDoe', alias: 'Alt 3', group: 'g-store', tags: ['alt'], status: 'valid', used: 12 * 3600_000, note: '' },
  { id: 2, username: 'Jane', displayName: 'Jane', alias: '', group: 'g-main', tags: ['main'], status: 'valid', used: 26 * 3600_000, note: '' }
]

const accounts = people.map((person, index) => ({
  id: `acc-${person.id}`,
  userId: person.id,
  username: person.username,
  displayName: person.displayName,
  alias: person.alias,
  description: person.note,
  groupId: person.group,
  tags: person.tags,
  pinned: !!person.pinned,
  order: index,
  createdAt: iso(60 * day),
  lastUsedAt: iso(person.used),
  lastValidatedAt: iso(6 * 3600_000),
  lastRefreshAt: iso(4 * day),
  status: person.status,
  avatarUrl: avatars[person.id] ?? null,
  cookie: `_|WARNING:-DO-NOT-SHARE-THIS.${'A'.repeat(180)}${index}`,
  password: index === 0 ? 'demo-password-value' : '',
  passwordUpdatedAt: index === 0 ? iso(3 * day) : null,
  browserTrackerId: tracker(index + 1)
}))

const doc = {
  version: 1,
  accounts,
  groups: [
    { id: 'g-main', name: 'Main', color: '#7c5cff', order: 0 },
    { id: 'g-store', name: 'Storage', color: '#22d3ee', order: 1 }
  ],
  meta: {
    apiToken: 'demo-api-token',
    createdAt: iso(60 * day),
    updatedAt: new Date().toISOString()
  }
}

const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })
cipher.setAAD(aad)
const data = Buffer.concat([cipher.update(JSON.stringify(doc), 'utf8'), cipher.final()])
const tag = cipher.getAuthTag()

const envelope = {
  format: 'altdeck.vault',
  version: 1,
  kdf,
  cipher: 'aes-256-gcm',
  iv: iv.toString('base64'),
  tag: tag.toString('base64'),
  data: data.toString('base64'),
  updatedAt: new Date().toISOString()
}

mkdirSync(dataDir, { recursive: true })
writeFileSync(join(dataDir, 'vault.altdeck'), JSON.stringify(envelope), { encoding: 'utf8', mode: 0o600 })
writeFileSync(
  join(dataDir, 'settings.json'),
  JSON.stringify(
    {
      theme: 'dark',
      accent: '#7c5cff',
      compactMode: false,
      multiInstance: false,
      autoClosePrevious: true,
      shuffleJobId: false,
      autoRefreshCookies: true,
      refreshAfterDays: 20,
      autoLockMinutes: 15,
      rememberDevice: false,
      devMode: true,
      confirmDangerous: true,
      launchStaggerMs: 1200,
      lastPlaceId: '920587237',
      recentGames: [
        { placeId: '920587237', name: 'Adopt Me!', icon: null, lastPlayedAt: iso(3600_000) },
        { placeId: '4924922222', name: 'Brookhaven RP', icon: null, lastPlayedAt: iso(2 * day) }
      ],
      favoriteGames: [{ placeId: '920587237', name: 'Adopt Me!', icon: null, lastPlayedAt: iso(3600_000) }],
      localApiEnabled: false,
      localApiPort: 7953,
      localApiAllowLaunch: false
    },
    null,
    2
  )
)

console.log(`fixture written to ${dataDir}`)
