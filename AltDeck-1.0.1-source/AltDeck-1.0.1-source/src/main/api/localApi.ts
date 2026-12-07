import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import type { Settings } from '../../shared/types'
import { recordActivity } from '../logger'
import type { AccountsService } from '../roblox/accounts'
import type { Launcher } from '../roblox/launcher'

interface ApiDeps {
  accounts: AccountsService
  launcher: Launcher
  getSettings: () => Settings
  getToken: () => string
}

const MAX_BODY = 64 * 1024

function json(response: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  })
  response.end(payload)
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    const buffer = chunk as Buffer
    size += buffer.length
    if (size > MAX_BODY) throw new Error('Body too large')
    chunks.push(buffer)
  }
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new Error('Invalid JSON body')
  }
}

function tokenMatches(provided: string, expected: string): boolean {
  if (!provided || !expected) return false
  const a = Buffer.from(provided)
  const b = Buffer.from(expected)
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}

/**
 * Opt-in, loopback-only automation API. Disabled by default. Requires a bearer
 * token, and launch is a second explicit opt-in.
 */
export class LocalApi {
  private server: Server | null = null
  private attempts = new Map<string, { count: number; resetAt: number }>()

  constructor(private readonly deps: ApiDeps) {}

  get running(): boolean {
    return this.server !== null
  }

  get port(): number {
    return this.deps.getSettings().localApiPort
  }

  async start(): Promise<boolean> {
    if (this.server) return true
    const settings = this.deps.getSettings()
    if (!settings.localApiEnabled) return false

    const server = createServer((request, response) => {
      void this.handle(request, response)
    })

    const bound = await new Promise<boolean>((resolve) => {
      server.once('error', (error) => {
        recordActivity('error', `Local API could not start: ${error.message}`)
        resolve(false)
      })
      server.listen(settings.localApiPort, '127.0.0.1', () => resolve(true))
    })

    if (!bound) return false
    this.server = server
    recordActivity('warn', `Local API listening on 127.0.0.1:${settings.localApiPort}`)
    return true
  }

  async stop(): Promise<void> {
    if (!this.server) return
    const server = this.server
    this.server = null
    await new Promise<void>((resolve) => server.close(() => resolve()))
    recordActivity('info', 'Local API stopped')
  }

  async restart(): Promise<boolean> {
    await this.stop()
    return this.start()
  }

  private rateLimited(address: string): boolean {
    const now = Date.now()
    const entry = this.attempts.get(address)
    if (!entry || entry.resetAt < now) {
      this.attempts.set(address, { count: 1, resetAt: now + 60_000 })
      return false
    }
    entry.count++
    return entry.count > 120
  }

  private authorize(request: IncomingMessage): boolean {
    const header = request.headers.authorization ?? ''
    const match = /^Bearer\s+(.+)$/i.exec(header)
    return tokenMatches(match?.[1] ?? '', this.deps.getToken())
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const address = request.socket.remoteAddress ?? 'unknown'
    if (this.rateLimited(address)) return json(response, 429, { error: 'Too many requests' })

    const url = new URL(request.url ?? '/', `http://127.0.0.1:${this.port}`)
    const method = request.method ?? 'GET'

    try {
      if (method === 'GET' && url.pathname === '/v1/health') {
        return json(response, 200, { ok: true, name: 'AltDeck', api: 1 })
      }

      if (!this.authorize(request)) {
        return json(response, 401, { error: 'Missing or invalid bearer token' })
      }

      const accounts = this.deps.accounts

      if (method === 'GET' && url.pathname === '/v1/accounts') {
        return json(
          response,
          200,
          accounts.list().map((account) => ({
            id: account.id,
            username: account.username,
            displayName: account.displayName,
            alias: account.alias,
            groupId: account.groupId,
            tags: account.tags,
            status: account.status,
            running: account.running,
            lastUsedAt: account.lastUsedAt
          }))
        )
      }

      if (method === 'GET' && url.pathname === '/v1/status') {
        return json(response, 200, { running: accounts.list().filter((a) => a.running).map((a) => a.username) })
      }

      if (method === 'POST' && url.pathname === '/v1/launch') {
        if (!this.deps.getSettings().localApiAllowLaunch) {
          return json(response, 403, { error: 'Launch via API is disabled in settings' })
        }
        const body = (await readBody(request)) as {
          accounts?: string[]
          placeId?: string
          jobId?: string
          vip?: boolean
        }
        const ids = (body.accounts ?? [])
          .map((identifier) => accounts.resolve(String(identifier))?.id)
          .filter((id): id is string => !!id)
        if (ids.length === 0) return json(response, 400, { error: 'No matching accounts' })
        if (!body.placeId) return json(response, 400, { error: 'placeId is required' })

        const results = await this.deps.launcher.launch({
          accountIds: ids,
          placeId: body.placeId,
          jobId: body.jobId,
          vip: body.vip
        })
        return json(response, 200, { results })
      }

      return json(response, 404, { error: 'Not found' })
    } catch (error) {
      return json(response, 400, { error: (error as Error).message })
    }
  }
}
