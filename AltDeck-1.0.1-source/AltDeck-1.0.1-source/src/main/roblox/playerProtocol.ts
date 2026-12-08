import { shell } from 'electron'
import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { promisify } from 'node:util'
import { logger } from '../logger'

const execFileAsync = promisify(execFile)

/** Schemes Roblox and its bootstrappers register for starting a client. */
const PLAYER_SCHEMES = ['roblox-player:', 'roblox:']

/**
 * `HKCU`/`HKLM` are listed separately because third-party bootstrappers
 * (Bloxstrap, Fishstrap, …) register themselves per user while Windows only
 * merges that view into `HKCR`. A stale key in one hive should not hide a
 * working handler in another.
 */
const REGISTRY_KEYS = [
  'HKCR\\roblox-player\\shell\\open\\command',
  'HKCU\\Software\\Classes\\roblox-player\\shell\\open\\command',
  'HKLM\\Software\\Classes\\roblox-player\\shell\\open\\command'
]

export interface PlayerCommand {
  executable: string
  args: string[]
}

export type ProtocolOpenMethod = 'shell' | 'handler' | 'rundll32'

/** True for the `roblox-player:` and `roblox:` links that start a client. */
export function isPlayerProtocol(url: string): boolean {
  const value = url.trim().toLowerCase()
  return PLAYER_SCHEMES.some((scheme) => value.startsWith(scheme))
}

/** Splits a registry command such as `"C:\\x\\launcher.exe" -player "%1"`. */
function splitCommandLine(command: string): PlayerCommand | null {
  const parts: string[] = []
  let current = ''
  let started = false
  let quoted = false

  for (const char of command) {
    if (char === '"') {
      quoted = !quoted
      started = true
      continue
    }
    if (!quoted && (char === ' ' || char === '\t')) {
      if (started) {
        parts.push(current)
        current = ''
        started = false
      }
      continue
    }
    current += char
    started = true
  }
  if (started) parts.push(current)

  const [executable, ...args] = parts
  if (!executable) return null
  return { executable, args }
}

function expandEnvironment(value: string): string {
  return value.replace(/%([^%]+)%/g, (whole, name: string) => process.env[name] ?? whole)
}

/**
 * The launcher Windows would start for a `roblox-player:` link, read from the
 * protocol registration. Returns null when nothing usable is registered (for
 * example after Roblox was uninstalled, or the registered executable moved).
 */
export async function readPlayerCommand(): Promise<PlayerCommand | null> {
  if (process.platform !== 'win32') return null

  for (const key of REGISTRY_KEYS) {
    let stdout: string
    try {
      ;({ stdout } = await execFileAsync('reg', ['query', key, '/ve'], {
        windowsHide: true,
        timeout: 5000
      }))
    } catch {
      continue
    }

    const line = stdout.split(/\r?\n/).find((row) => /REG_(?:EXPAND_)?SZ\s+/i.test(row))
    const match = line ? /REG_(?:EXPAND_)?SZ\s+(.*)$/i.exec(line) : null
    const command = match?.[1]?.trim()
    if (!command) continue

    const parsed = splitCommandLine(command)
    if (!parsed) continue

    const executable = expandEnvironment(parsed.executable)
    if (!existsSync(executable)) {
      logger.warn(`The roblox-player handler in ${key} points at a missing file: ${executable}`)
      continue
    }
    return { executable, args: parsed.args }
  }

  return null
}

function withLaunchUrl(command: PlayerCommand, url: string): string[] {
  if (command.args.length === 0) return [url]
  let replaced = false
  const args = command.args.map((arg) => {
    if (!arg.includes('%1')) return arg
    replaced = true
    return arg.split('%1').join(url)
  })
  if (!replaced) args.push(url)
  return args
}

function spawnDetached(executable: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (ok: boolean): void => {
      if (settled) return
      settled = true
      resolve(ok)
    }

    try {
      const child = spawn(executable, args, { detached: true, stdio: 'ignore', windowsHide: false })
      child.once('error', (error) => {
        logger.warn(`Could not start ${executable}: ${error.message}`)
        finish(false)
      })
      child.once('spawn', () => {
        child.unref()
        finish(true)
      })
    } catch (error) {
      logger.warn(`Could not start ${executable}: ${(error as Error).message}`)
      finish(false)
    }
  })
}

/**
 * Hands a Roblox launch link to Windows. `shell.openExternal` is the normal
 * path; if the shell hand-off is refused (missing association, blocked
 * protocol, an unregistered bootstrapper) the registered launcher is started
 * directly, then the generic `FileProtocolHandler` as a last resort.
 */
export async function openPlayerProtocol(url: string): Promise<ProtocolOpenMethod> {
  if (!isPlayerProtocol(url)) throw new Error('That is not a Roblox launch link')

  try {
    await shell.openExternal(url)
    return 'shell'
  } catch (error) {
    logger.warn(`Windows refused the Roblox launch link: ${(error as Error).message}`)
  }

  const command = await readPlayerCommand()
  if (command && (await spawnDetached(command.executable, withLaunchUrl(command, url)))) {
    return 'handler'
  }

  if (
    process.platform === 'win32' &&
    (await spawnDetached('rundll32.exe', ['url.dll,FileProtocolHandler', url]))
  ) {
    return 'rundll32'
  }

  throw new Error(
    'Windows could not start the Roblox launcher. Install the Roblox Player (or run your bootstrapper once) and try again.'
  )
}
