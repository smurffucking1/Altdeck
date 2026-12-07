import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { SETTINGS_FILE } from '../../shared/constants'
import type { Settings } from '../../shared/types'
import { logger } from '../logger'

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  accent: '#7c5cff',
  compactMode: false,
  multiInstance: false,
  autoClosePrevious: true,
  shuffleJobId: false,
  autoRefreshCookies: true,
  refreshAfterDays: 20,
  autoLockMinutes: 15,
  rememberDevice: false,
  savePasswords: true,
  devMode: false,
  confirmDangerous: true,
  launchStaggerMs: 1200,
  lastPlaceId: '',
  recentGames: [],
  favoriteGames: [],
  localApiEnabled: false,
  localApiPort: 7953,
  localApiAllowLaunch: false
}

let settings: Settings = { ...DEFAULT_SETTINGS }
let path = ''

function coerce(raw: unknown): Settings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS }
  const input = raw as Record<string, unknown>
  const out: Settings = { ...DEFAULT_SETTINGS }

  const pick = <K extends keyof Settings>(key: K, test: (value: unknown) => boolean): void => {
    const value = (input as Record<string, unknown>)[key as string]
    if (test(value)) out[key] = value as Settings[K]
  }

  const isString = (v: unknown) => typeof v === 'string' && v.length <= 200
  const isBool = (v: unknown) => typeof v === 'boolean'
  const isNum = (min: number, max: number) => (v: unknown) =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
  const isGames = (v: unknown) =>
    Array.isArray(v) &&
    v.length <= 40 &&
    v.every((g: unknown) => {
      if (!g || typeof g !== 'object') return false
      const game = g as Record<string, unknown>
      return typeof game.placeId === 'string' && typeof game.name === 'string'
    })

  pick('theme', (v) => v === 'system' || v === 'dark' || v === 'light')
  pick('accent', (v) => typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v))
  pick('compactMode', isBool)
  pick('multiInstance', isBool)
  pick('autoClosePrevious', isBool)
  pick('shuffleJobId', isBool)
  pick('autoRefreshCookies', isBool)
  pick('refreshAfterDays', isNum(1, 365))
  pick('autoLockMinutes', isNum(0, 240))
  pick('rememberDevice', isBool)
  pick('savePasswords', isBool)
  pick('devMode', isBool)
  pick('confirmDangerous', isBool)
  pick('launchStaggerMs', isNum(0, 20000))
  pick('lastPlaceId', (v) => typeof v === 'string' && v.length <= 200)
  pick('recentGames', isGames)
  pick('favoriteGames', isGames)
  pick('localApiEnabled', isBool)
  pick('localApiPort', isNum(1024, 65535))
  pick('localApiAllowLaunch', isBool)

  if (isString(input.accent)) out.accent = input.accent as string
  return out
}

export function initSettings(): void {
  path = join(app.getPath('userData'), SETTINGS_FILE)
  mkdirSync(dirname(path), { recursive: true })
  if (!existsSync(path)) return
  try {
    settings = coerce(JSON.parse(readFileSync(path, 'utf8')))
  } catch (error) {
    logger.warn(`Could not read settings, using defaults: ${String(error)}`)
  }
}

export function getSettings(): Settings {
  return { ...settings, recentGames: [...settings.recentGames], favoriteGames: [...settings.favoriteGames] }
}

export function saveSettings(): void {
  if (!path) return
  const temp = `${path}.tmp`
  try {
    writeFileSync(temp, JSON.stringify(settings, null, 2), { encoding: 'utf8', mode: 0o600 })
    renameSync(temp, path)
  } catch (error) {
    logger.error(`Failed to save settings: ${String(error)}`)
  }
}

export function patchSettings(patch: Partial<Settings>): Settings {
  settings = coerce({ ...settings, ...patch })
  saveSettings()
  return getSettings()
}

export function rememberGame(placeId: string, name: string, icon: string | null): void {
  if (!placeId) return
  const entry = { placeId, name: name || `Place ${placeId}`, icon, lastPlayedAt: new Date().toISOString() }
  settings.recentGames = [entry, ...settings.recentGames.filter((g) => g.placeId !== placeId)].slice(0, 12)
  saveSettings()
}
