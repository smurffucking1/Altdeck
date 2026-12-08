import { clipboard } from 'electron'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { LaunchRequest, LaunchResult, ResolvedTarget, Settings } from '../../shared/types'
import { ROBLOX } from '../../shared/constants'
import { logger, recordActivity } from '../logger'
import type { AccountsService } from './accounts'
import { describeStatus, RobloxError, type RobloxSession } from './http'
import type { MutexHolder } from './mutex'
import { openPlayerProtocol, readPlayerCommand } from './playerProtocol'
import type { RobloxProcessTracker } from './processes'
import { fetchGameInfo, pickRandomServer } from './servers'

const execFileAsync = promisify(execFile)

interface Target {
  placeId: string
  jobId: string
  linkCode: string
  shareCode: string
  vip: boolean
  followUserId: string
}

export interface ParsedPlaceInput {
  placeId: string
  linkCode: string
  shareCode: string
  /** A bare 32-character code whose meaning depends on whether a place is known. */
  bareCode: string
}

function decodePart(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/**
 * Understands every shape a Roblox destination is pasted in:
 *
 * - `123456789` / a `/games/123456789/...` URL
 * - `?privateServerLinkCode=...` (legacy private-server links)
 * - `https://www.roblox.com/share?code=...&type=Server` (current invites)
 * - `roblox://navigation/share_links?code=...&type=Server`
 * - a bare 32-character share code
 */
export function parsePlaceInput(input: string): ParsedPlaceInput {
  const value = input.trim()
  const placeMatch = /\/games\/(\d{3,20})/i.exec(value)
  const numeric = /^\d{3,20}$/.test(value) ? value : ''
  const linkMatch = /[?&]privateServerLinkCode=([^&#\s]+)/i.exec(value)
  const codeMatch = /[?&]code=([0-9a-f]{32})(?:[&#\s]|$)/i.exec(value)
  const sharePage = /\/(?:share|share-links)(?:[?#]|$)|share_links/i.test(value)
  const serverType = /[?&]type=Server(?:[&#\s]|$)/i.test(value)
  const bare = /^[0-9a-f]{32}$/i.test(value) ? value : ''

  return {
    placeId: numeric || placeMatch?.[1] || '',
    linkCode: linkMatch ? decodePart(linkMatch[1]!) : '',
    // `/share?code=` and `share_links` links carry an invitation id, not a
    // private-server link code. Resolving them needs an authenticated session.
    shareCode: codeMatch && (sharePage || serverType) ? decodePart(codeMatch[1]!) : '',
    bareCode: bare
  }
}

function normalizeTarget(req: LaunchRequest): Target {
  const parsed = parsePlaceInput(req.placeId)
  let placeId = parsed.placeId
  let linkCode = parsed.linkCode
  let shareCode = parsed.shareCode
  let vip = !!req.vip
  let jobId = (req.jobId ?? '').trim()

  if (jobId) {
    const job = parsePlaceInput(jobId)
    if (job.shareCode) {
      shareCode = job.shareCode
      vip = true
      jobId = ''
    } else if (job.linkCode) {
      linkCode = job.linkCode
      if (!placeId && job.placeId) placeId = job.placeId
      vip = true
      jobId = ''
    } else if (job.bareCode) {
      // With a place the code is a legacy link code; without one it can only
      // be a share code, which resolves its own destination.
      if (placeId) linkCode = job.bareCode
      else if (!shareCode) shareCode = job.bareCode
      vip = true
      jobId = ''
    } else if (/^(?:https?|roblox):/i.test(jobId)) {
      if (job.placeId && !placeId) placeId = job.placeId
      jobId = ''
    }
  }

  if (!shareCode && !linkCode && parsed.bareCode) {
    if (placeId) linkCode = parsed.bareCode
    else shareCode = parsed.bareCode
  }

  if (shareCode || linkCode) vip = true
  return { placeId, jobId, linkCode, shareCode, vip, followUserId: (req.followUserId ?? '').trim() }
}

export class Launcher {
  private protocolChecked: boolean | null = null

  constructor(
    private readonly accounts: AccountsService,
    private readonly tracker: RobloxProcessTracker,
    private readonly mutex: MutexHolder,
    private readonly getSettings: () => Settings
  ) {}

  async isProtocolRegistered(): Promise<boolean> {
    // Only a positive result is cached: installing Roblox (or switching to a
    // bootstrapper) while AltDeck is running must not keep failing forever.
    if (this.protocolChecked) return true
    this.protocolChecked = (await readPlayerCommand()) !== null
    return this.protocolChecked
  }

  private async accessCodeFor(session: RobloxSession, placeId: string, linkCode: string): Promise<string> {
    // Preferred: the same endpoint the site uses. It resolves the invitation
    // straight to a UUID access code and does not depend on page markup.
    try {
      const data = await session.json<{ data?: { accessCode?: string }[] }>(
        `${ROBLOX.games}/v1/games/${placeId}/private-servers?linkCode=${encodeURIComponent(linkCode)}`
      )
      const accessCode = data.data?.find((server) => server.accessCode)?.accessCode
      if (accessCode) return accessCode
    } catch {
      /* fall through to the game page */
    }

    const response = await session.request(
      `${ROBLOX.www}/games/${placeId}?privateServerLinkCode=${encodeURIComponent(linkCode)}`,
      { redirect: 'follow' }
    )
    const html = response.text
    const patterns = [
      /"accessCode"\s*:\s*"([0-9a-f-]{36})"/i,
      /accessCode=([0-9a-f-]{36})/i,
      /data-private-server-access-code="([0-9a-f-]{36})"/i
    ]
    for (const pattern of patterns) {
      const match = pattern.exec(html)
      if (match?.[1]) return match[1]
    }
    return ''
  }

  /**
   * Resolve `https://www.roblox.com/share?code=...&type=Server` to the place and
   * private-server link code. Roblox requires an authenticated session for this
   * endpoint, so try the working accounts in order.
   */
  private async resolveShareInvite(
    session: RobloxSession,
    shareCode: string
  ): Promise<{ placeId: string; linkCode: string }> {
    const endpoint = `${ROBLOX.apis}/sharelinks/v1/resolve-link`
    const body = JSON.stringify({ linkId: shareCode, linkType: 'Server' })

    const send = (csrf?: string) =>
      session.request(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Referer: `${ROBLOX.www}/`,
          ...(csrf ? { 'X-CSRF-TOKEN': csrf } : {})
        },
        body
      })

    let response = await send()
    if (response.status === 403) {
      const token = response.headers.get('x-csrf-token')
      if (token) response = await send(token)
    }
    if (response.status < 200 || response.status >= 300) {
      throw new RobloxError(describeStatus(response), response.status)
    }

    let data: { privateServerInviteData?: { universeId?: number; linkCode?: string } | null }
    try {
      data = JSON.parse(response.text)
    } catch {
      throw new Error('Roblox returned an unexpected share-link response')
    }

    const invite = data.privateServerInviteData
    if (!invite?.universeId) throw new Error('This private-server link is invalid or has expired')
    if (!invite.linkCode) throw new Error('Roblox did not return a private-server code for this link')

    const details = await session.json<{ data?: { rootPlaceId?: number }[] }>(
      `${ROBLOX.games}/v1/games?universeIds=${invite.universeId}`
    )
    const rootPlaceId = details.data?.[0]?.rootPlaceId
    if (!rootPlaceId) throw new Error('Could not find the game behind this private-server link')

    return { placeId: String(rootPlaceId), linkCode: invite.linkCode }
  }

  private async resolveShareTarget(shareCode: string): Promise<{ placeId: string; linkCode: string }> {
    const accounts = this.accounts.list()
    const ordered = [
      ...accounts.filter((account) => account.status === 'valid'),
      ...accounts.filter((account) => account.status !== 'valid')
    ]
    if (ordered.length === 0) {
      throw new Error('Add an account first — resolving a share link needs a Roblox session')
    }

    let lastError: unknown
    // A few attempts are enough to skip an expired cookie without turning a
    // bad link into a burst of requests across every saved account.
    for (const account of ordered.slice(0, 6)) {
      try {
        return await this.resolveShareInvite(this.accounts.sessionFor(account.id), shareCode)
      } catch (error) {
        lastError = error
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Could not resolve this private-server link')
  }

  /** Resolve any pasted destination without launching anything. */
  async resolveTarget(input: string): Promise<ResolvedTarget> {
    const parsed = parsePlaceInput(input)
    let placeId = parsed.placeId
    let linkCode = parsed.linkCode
    const shareCode = parsed.shareCode || (parsed.placeId ? '' : parsed.bareCode)

    if (shareCode && !linkCode) {
      const resolved = await this.resolveShareTarget(shareCode)
      placeId = resolved.placeId
      linkCode = resolved.linkCode
    }
    if (!placeId) {
      throw new Error('Paste a game link, numeric Place ID, or private-server share link')
    }

    const game = await fetchGameInfo(placeId)
    return { placeId, linkCode, gameName: game?.name ?? '' }
  }

  private buildUrl(
    ticket: string,
    target: { placeId: string; jobId: string; accessCode: string; linkCode: string; vip: boolean; followUserId: string },
    trackerId: string
  ): string {
    let launchUrl: string
    if (target.followUserId) {
      launchUrl = `${ROBLOX.assetGame}/game/PlaceLauncher.ashx?request=RequestFollowUser&userId=${encodeURIComponent(
        target.followUserId
      )}`
    } else if (target.vip) {
      launchUrl = `${ROBLOX.assetGame}/game/PlaceLauncher.ashx?request=RequestPrivateGame&browserTrackerId=${trackerId}&placeId=${
        target.placeId
      }&accessCode=${encodeURIComponent(target.accessCode)}&linkCode=${encodeURIComponent(target.linkCode)}`
    } else if (target.jobId) {
      launchUrl = `${ROBLOX.assetGame}/game/PlaceLauncher.ashx?request=RequestGameJob&browserTrackerId=${trackerId}&placeId=${
        target.placeId
      }&gameId=${encodeURIComponent(target.jobId)}&isPlayTogetherGame=false`
    } else {
      launchUrl = `${ROBLOX.assetGame}/game/PlaceLauncher.ashx?request=RequestGame&browserTrackerId=${trackerId}&placeId=${target.placeId}&isPlayTogetherGame=false`
    }

    const launchTime = Date.now()
    return (
      `roblox-player:1+launchmode:play` +
      `+gameinfo:${ticket}` +
      `+launchtime:${launchTime}` +
      `+placelauncherurl:${encodeURIComponent(launchUrl)}` +
      `+browsertrackerid:${trackerId}` +
      `+robloxLocale:en_us+gameLocale:en_us+channel:+LaunchExp:InApp`
    )
  }

  async launch(req: LaunchRequest): Promise<LaunchResult[]> {
    const settings = this.getSettings()
    const target = normalizeTarget(req)
    if (!target.placeId && !target.shareCode && !target.followUserId) {
      throw new Error('Enter a valid Place ID, game link, or VIP server link')
    }
    if (!(await this.isProtocolRegistered())) {
      throw new Error(
        'Roblox is not installed, or its roblox-player link handler is broken. Install the Roblox Player (or run your bootstrapper once) and try again.'
      )
    }
    if (settings.multiInstance) await this.mutex.start()

    // Share links do not contain a Place ID; resolve them once, before the
    // launch loop, so every account targets the same private server.
    if (target.shareCode && !target.linkCode) {
      const resolved = await this.resolveShareTarget(target.shareCode)
      target.placeId = resolved.placeId
      target.linkCode = resolved.linkCode
      target.vip = true
    }
    if (!target.placeId && !target.followUserId) {
      throw new Error('Enter a valid Place ID, game link, or VIP server link')
    }

    const results: LaunchResult[] = []
    const stagger = Math.max(0, req.staggerMs ?? settings.launchStaggerMs)

    for (const accountId of req.accountIds) {
      const record = this.accounts.record(accountId)
      try {
        if (settings.autoClosePrevious) await this.closeExisting(record.browserTrackerId)

        const session = this.accounts.sessionFor(record.id)
        const ticket = await session.authenticationTicket()

        let accessCode = ''
        if (target.vip && target.linkCode) {
          accessCode = await this.accessCodeFor(session, target.placeId, target.linkCode)
          if (!accessCode) {
            throw new Error('The private-server link is invalid, expired, or this account does not have access')
          }
        }

        let jobId = target.jobId
        if (settings.shuffleJobId && !jobId && !target.vip && !target.followUserId) {
          try {
            jobId = await pickRandomServer(session, target.placeId)
          } catch {
            /* fall back to a normal join */
          }
        }

        const url = this.buildUrl(ticket, { ...target, jobId, accessCode }, record.browserTrackerId)
        const method = await openPlayerProtocol(url)
        logger.info(`Handed the launch link for @${record.username} to Windows (${method})`)
        this.accounts.markLaunched(record.id)
        recordActivity('info', `Launched @${record.username}`, record.username)
        results.push({
          accountId: record.id,
          username: record.username,
          ok: true,
          message: 'Launched',
          placeId: target.placeId
        })
      } catch (error) {
        const message = (error as Error).message
        recordActivity('error', `Launch failed for @${record.username}: ${message}`, record.username)
        results.push({ accountId: record.id, username: record.username, ok: false, message })
      }

      if (stagger > 0) await new Promise((resolve) => setTimeout(resolve, stagger))
    }

    return results
  }

  async closeExisting(trackerId: string): Promise<void> {
    const pid = this.tracker.pidForTracker(trackerId)
    if (!pid) return
    try {
      // Ask the client to close first so it can disconnect cleanly; otherwise
      // Roblox may report "same account launched from a different device".
      await execFileAsync('taskkill.exe', ['/PID', String(pid)], { windowsHide: true, timeout: 4000 })
      await new Promise((resolve) => setTimeout(resolve, 450))
      await execFileAsync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true,
        timeout: 4000
      }).catch(() => undefined)
      this.tracker.markKilled(pid)
    } catch {
      /* the process may have already exited */
    }
  }

  async kill(accountId: string): Promise<void> {
    const record = this.accounts.record(accountId)
    const pid = this.tracker.pidForTracker(record.browserTrackerId)
    if (!pid) throw new Error('That account is not running')
    await this.tracker.killPid(pid)
    recordActivity('info', `Closed @${record.username}`, record.username)
  }

  async copyJoinLink(accountId: string, placeId: string, jobId: string): Promise<void> {
    const record = this.accounts.record(accountId)
    const target = normalizeTarget({ accountIds: [accountId], placeId, jobId })
    if (target.shareCode && !target.linkCode) {
      const resolved = await this.resolveShareTarget(target.shareCode)
      target.placeId = resolved.placeId
      target.linkCode = resolved.linkCode
      target.vip = true
    }
    const session = this.accounts.sessionFor(record.id)
    const ticket = await session.authenticationTicket()
    let accessCode = ''
    if (target.vip && target.linkCode) {
      accessCode = await this.accessCodeFor(session, target.placeId, target.linkCode)
      if (!accessCode) throw new Error('This private-server link did not grant access')
    }
    const url = this.buildUrl(ticket, { ...target, accessCode }, record.browserTrackerId)
    await clipboard.writeText(url)
    recordActivity('warn', `Copied a rbx-player link for @${record.username}`, record.username)
  }
}
