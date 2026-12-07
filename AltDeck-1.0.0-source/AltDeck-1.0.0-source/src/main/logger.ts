import { app } from 'electron'
import { createWriteStream, existsSync, mkdirSync, readFileSync, appendFileSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { ActivityEvent } from '../shared/types'

const MAX_LOG_BYTES = 2 * 1024 * 1024

let logPath = ''
let activityPath = ''
let activity: ActivityEvent[] = []
let seq = 0
const listeners = new Set<(event: ActivityEvent) => void>()

const SECRET_PATTERNS = [
  /\.ROBLOSECURITY=[^;\s]+/gi,
  /rbx-authentication-ticket:\s*\S+/gi,
  /"cookie"\s*:\s*"[^"]+"/gi,
  /_|WARNING:-DO-NOT-SHARE[^\s"']*/gi,
  /(password|token|secret)\s*[:=]\s*["']?[^"'\s,}]+/gi
]

export function redact(text: string): string {
  let out = text
  for (const pattern of SECRET_PATTERNS) out = out.replace(pattern, '[redacted]')
  return out
}

export function initLogger(): void {
  const dir = join(app.getPath('userData'), 'logs')
  mkdirSync(dir, { recursive: true })
  logPath = join(dir, 'app.log')
  activityPath = join(dir, 'activity.jsonl')

  try {
    if (existsSync(logPath) && statSync(logPath).size > MAX_LOG_BYTES) {
      renameSync(logPath, `${logPath}.old`)
    }
  } catch {
    /* best effort */
  }

  try {
    if (existsSync(activityPath)) {
      const lines = readFileSync(activityPath, 'utf8').trim().split('\n').filter(Boolean)
      activity = lines
        .slice(-400)
        .map((line) => {
          try {
            return JSON.parse(line) as ActivityEvent
          } catch {
            return null
          }
        })
        .filter((event): event is ActivityEvent => event !== null)
    }
  } catch {
    activity = []
  }
}

function write(level: 'info' | 'warn' | 'error', message: string): void {
  const line = `${new Date().toISOString()} [${level}] ${redact(message)}\n`
  try {
    if (logPath) createWriteStream(logPath, { flags: 'a' }).end(line)
  } catch {
    /* never let logging break the app */
  }
  if (level === 'error') console.error(redact(message))
  else if (level === 'warn') console.warn(redact(message))
  else console.log(redact(message))
}

export const logger = {
  info: (message: string) => write('info', message),
  warn: (message: string) => write('warn', message),
  error: (message: string) => write('error', message)
}

export function recordActivity(
  level: ActivityEvent['level'],
  message: string,
  account?: string
): ActivityEvent {
  const event: ActivityEvent = {
    id: `${Date.now().toString(36)}-${(seq++).toString(36)}`,
    at: new Date().toISOString(),
    level,
    message: redact(message),
    account
  }
  activity.push(event)
  if (activity.length > 400) activity = activity.slice(-400)

  try {
    if (activityPath) appendFileSync(activityPath, JSON.stringify(event) + '\n')
  } catch {
    /* best effort */
  }

  for (const listener of listeners) listener(event)
  if (level === 'error') logger.error(message)
  else if (level === 'warn') logger.warn(message)
  else logger.info(message)

  return event
}

export function getActivity(): ActivityEvent[] {
  return [...activity].reverse()
}

export function clearActivity(): void {
  activity = []
  try {
    if (activityPath) appendFileSync(activityPath, '')
  } catch {
    /* best effort */
  }
}

export function onActivity(listener: (event: ActivityEvent) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
