import { session } from 'electron'
import { COOKIE_NAME, GAME_REFERER, ROBLOX, USER_AGENT } from '../../shared/constants'
import { logger } from '../logger'

const TIMEOUT_MS = 20_000
const CSRF_TTL_MS = 4 * 60_000

let fallbackSession: Electron.Session | null = null

/** Chromium transport for networks where Node's undici cannot connect
 *  (proxy setup, corporate TLS interception). The partition is in-memory and
 *  `credentials: 'omit'` keeps it from retaining cookies between accounts. */
function netTransport(): Electron.Session {
  if (!fallbackSession) fallbackSession = session.fromPartition('altdeck-http')
  return fallbackSession
}

export interface RbxResponse {
  status: number
  headers: Headers
  text: string
}

export class RobloxError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null
  ) {
    super(message)
    this.name = 'RobloxError'
  }
}

export interface AuthenticatedUser {
  id: number
  name: string
  displayName: string
}

interface SessionOptions {
  cookie: string
  onCookie?: (cookie: string) => void
}

/**
 * One HTTP session per account. Roblox separates logins by `.ROBLOSECURITY`
 * cookie — there is no shared jar here, so accounts can never leak into each
 * other. All secrets stay in this object (main process only).
 */
export class RobloxSession {
  private cookie: string
  private readonly onCookie?: (cookie: string) => void
  private csrfToken = ''
  private csrfAt = 0
  private lastTicketAt = 0

  constructor(options: SessionOptions) {
    this.cookie = options.cookie
    this.onCookie = options.onCookie
  }

  get currentCookie(): string {
    return this.cookie
  }

  private captureCookies(headers: Headers): void {
    const setCookies = headers.getSetCookie?.() ?? []
    for (const raw of setCookies) {
      const [pair] = raw.split(';')
      if (!pair) continue
      const index = pair.indexOf('=')
      if (index < 0) continue
      const name = pair.slice(0, index).trim()
      const value = pair.slice(index + 1).trim()
      if (name === COOKIE_NAME && value) {
        this.cookie = value
        this.onCookie?.(value)
      }
    }
  }

  async request(
    url: string,
    init: RequestInit & { redirect?: 'follow' | 'manual' | 'error' } = {}
  ): Promise<RbxResponse> {
    const headers = new Headers(init.headers)
    headers.set('Cookie', `${COOKIE_NAME}=${this.cookie}`)
    headers.set('User-Agent', USER_AGENT)
    headers.set('Accept', 'application/json, text/plain, */*')
    headers.set('Accept-Language', 'en-US,en;q=0.9')
    headers.set('Origin', ROBLOX.www)
    if (!headers.has('Referer')) headers.set('Referer', GAME_REFERER)

    let response: Response
    try {
      response = await fetch(url, {
        ...init,
        headers,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: init.redirect ?? 'follow'
      })
    } catch (nodeError) {
      try {
        response = (await netTransport().fetch(url, {
          ...init,
          headers,
          credentials: 'omit',
          signal: AbortSignal.timeout(TIMEOUT_MS),
          redirect: init.redirect ?? 'follow'
        })) as unknown as Response
        logger.warn(`Node network failed for ${new URL(url).host}; used Chromium transport`)
      } catch (chromiumError) {
        const cause = (chromiumError as { cause?: { code?: string } }).cause?.code ??
          (nodeError as { cause?: { code?: string } }).cause?.code
        const message = (chromiumError as Error).message || (nodeError as Error).message || 'fetch failed'
        throw new RobloxError(`Network error${cause ? ` (${cause})` : ''}: ${message}`, null)
      }
    }

    this.captureCookies(response.headers)
    const text = await response.text()
    return { status: response.status, headers: response.headers, text }
  }

  async json<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await this.request(url, init)
    if (response.status < 200 || response.status >= 300) {
      throw new RobloxError(describeStatus(response), response.status)
    }
    try {
      return JSON.parse(response.text) as T
    } catch {
      throw new RobloxError('Roblox returned an unexpected response', response.status)
    }
  }

  async csrf(force = false): Promise<string> {
    if (!force && this.csrfToken && Date.now() - this.csrfAt < CSRF_TTL_MS) return this.csrfToken

    const response = await this.request(`${ROBLOX.auth}/v1/authentication-ticket/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}'
    })

    const token = response.headers.get('x-csrf-token')
    if (token) {
      this.csrfToken = token
      this.csrfAt = Date.now()
      return token
    }
    throw new RobloxError('Could not obtain a CSRF token. The session may be invalid.', response.status)
  }

  /** Validate the cookie without touching the ticket endpoint. */
  async validate(): Promise<AuthenticatedUser> {
    const response = await this.request(`${ROBLOX.users}/v1/users/authenticated`)
    if (response.status === 401) throw new RobloxError('Session expired — re-add this account', 401)
    if (response.status < 200 || response.status >= 300) {
      throw new RobloxError(describeStatus(response), response.status)
    }
    const data = JSON.parse(response.text) as AuthenticatedUser
    if (!data?.id || !data?.name) throw new RobloxError('Roblox did not return an account', response.status)
    return { id: data.id, name: data.name, displayName: data.displayName ?? data.name }
  }

  /**
   * The actual login hand-off: exchange the cookie for a short-lived auth
   * ticket that the desktop client accepts. This is what keeps each account in
   * its own client instance instead of injecting cookies into a running one.
   */
  async authenticationTicket(): Promise<string> {
    const wait = 3_000 - (Date.now() - this.lastTicketAt)
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
    this.lastTicketAt = Date.now()

    for (let attempt = 0; attempt < 2; attempt++) {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Referer: GAME_REFERER,
        Origin: ROBLOX.www
      }
      if (attempt === 1) {
        headers['X-CSRF-TOKEN'] =
          this.csrfToken && Date.now() - this.csrfAt < CSRF_TTL_MS ? this.csrfToken : await this.csrf(true)
      }

      const response = await this.request(`${ROBLOX.auth}/v1/authentication-ticket/`, {
        method: 'POST',
        headers,
        body: '{}'
      })

      const ticket = response.headers.get('rbx-authentication-ticket')
      if (ticket) return ticket

      if (response.status === 403 && attempt === 0) {
        const token = response.headers.get('x-csrf-token')
        if (token) {
          this.csrfToken = token
          this.csrfAt = Date.now()
          continue
        }
      }

      if (response.status === 401) throw new RobloxError('Session expired — re-add this account', 401)
      if (response.status === 429) throw new RobloxError('Roblox is rate limiting launches. Wait a minute.', 429)

      logger.warn(`Ticket request failed with ${response.status}`)
      throw new RobloxError(describeStatus(response), response.status)
    }

    throw new RobloxError('Roblox refused to issue an authentication ticket', null)
  }

  /** Rotates the cookie by signing out every other session. */
  async refreshCookie(): Promise<string> {
    const token = await this.csrf()
    const body = new URLSearchParams().toString()
    const response = await this.request(
      `${ROBLOX.www}/authentication/signoutfromallsessionsandreauthenticate`,
      {
        method: 'POST',
        headers: {
          'X-CSRF-TOKEN': token,
          'Content-Type': 'application/x-www-form-urlencoded',
          Referer: `${ROBLOX.www}/my/account`
        },
        body
      }
    )
    if (response.status === 403) {
      const retryToken = response.headers.get('x-csrf-token')
      if (retryToken) {
        const retry = await this.request(
          `${ROBLOX.www}/authentication/signoutfromallsessionsandreauthenticate`,
          {
            method: 'POST',
            headers: {
              'X-CSRF-TOKEN': retryToken,
              'Content-Type': 'application/x-www-form-urlencoded',
              Referer: `${ROBLOX.www}/my/account`
            },
            body
          }
        )
        if (retry.status >= 200 && retry.status < 300) return this.cookie
      }
    }
    if (response.status < 200 || response.status >= 300) {
      throw new RobloxError(describeStatus(response), response.status)
    }
    return this.cookie
  }

  async changePassword(current: string, next: string): Promise<void> {
    const token = await this.csrf()
    const body = new URLSearchParams({ currentPassword: current, newPassword: next }).toString()
    const response = await this.request(`${ROBLOX.www}/v2/user/passwords/change`, {
      method: 'POST',
      headers: {
        'X-CSRF-TOKEN': token,
        'Content-Type': 'application/x-www-form-urlencoded',
        Referer: `${ROBLOX.www}/`
      },
      body
    })
    if (response.status === 403) throw new RobloxError('Roblox rejected the change (CSRF or PIN required)', 403)
    if (response.status < 200 || response.status >= 300) {
      throw new RobloxError(describeStatus(response), response.status)
    }
  }
}

export function describeStatus(response: RbxResponse): string {
  switch (response.status) {
    case 401:
      return 'Session expired — re-add this account'
    case 403:
      return 'Roblox rejected the request (CSRF/PIN/captcha)'
    case 429:
      return 'Rate limited by Roblox — wait a minute and retry'
    case 400:
      return 'Roblox rejected the request (invalid input)'
    default:
      if (response.status >= 500) return `Roblox is having trouble (${response.status})`
      return `Roblox request failed (${response.status})`
  }
}

/** Public endpoint helper (no cookie needed). */
export async function publicJson<T>(url: string): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    })
  } catch (nodeError) {
    try {
      response = (await netTransport().fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        credentials: 'omit',
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })) as unknown as Response
    } catch {
      throw new RobloxError(`Network error: ${(nodeError as Error).message}`, null)
    }
  }
  if (!response.ok) throw new RobloxError(`Roblox request failed (${response.status})`, response.status)
  return (await response.json()) as T
}

export async function avatarUrlFor(userId: number): Promise<string | null> {
  try {
    const data = await publicJson<{ data: { imageUrl?: string; state?: string }[] }>(
      `${ROBLOX.thumbnails}/v1/users/avatar-headshot?userIds=${userId}&size=150x150&format=Png&isCircular=false`
    )
    return data.data?.[0]?.imageUrl ?? null
  } catch {
    return null
  }
}
