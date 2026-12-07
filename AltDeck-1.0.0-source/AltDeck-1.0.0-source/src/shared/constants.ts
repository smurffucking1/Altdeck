/** Roblox endpoints + constants shared by the main process. */

export const ROBLOX = {
  www: 'https://www.roblox.com',
  auth: 'https://auth.roblox.com',
  users: 'https://users.roblox.com',
  games: 'https://games.roblox.com',
  thumbnails: 'https://thumbnails.roblox.com',
  accountSettings: 'https://accountsettings.roblox.com',
  apis: 'https://apis.roblox.com',
  gameJoin: 'https://gamejoin.roblox.com',
  assetGame: 'https://assetgame.roblox.com'
} as const

/** A real game page is required as the Referer for authentication tickets. */
export const GAME_REFERER = 'https://www.roblox.com/games/4924922222/'

export const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

export const COOKIE_NAME = '.ROBLOSECURITY'

/** Roblox's single-instance guard. Holding this (unowned) is enough to allow
 *  more than one client on modern builds. */
export const SINGLETON_MUTEX = 'ROBLOX_singletonEvent'
export const SINGLETON_MUTEX_LEGACY = 'ROBLOX_singletonMutex'

export const VAULT_FILE = 'vault.altdeck'
export const DEVICE_KEY_FILE = 'device.key'
export const SETTINGS_FILE = 'settings.json'
export const LOG_DIR = 'logs'
