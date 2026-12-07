import { clipboard, shell } from 'electron'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { LaunchRequest, LaunchResult, Settings } from '../../shared/types'
import { ROBLOX } from '../../shared/constants'
import { recordActivity } from '../logger'
import type { AccountsService } from './accounts'
import type { RobloxSession } from './http'
import type { MutexHolder } from './mutex'
import type { RobloxProcessTracker } from './processes'
import { pickRandomServer } from './servers'

const execFileAsync = promisify(execFile)

interface Target {
  placeId: string
  jobId: string
  linkCode: string
  vip: boolean
  followUserId: string
}

export function parsePlaceInput(input: string): { placeId: string; linkCode: string } {
  const value = input.trim()
  const linkMatch = /[?&]privateServerLinkCode=([^&\s]+)/i.exec(value)
  const placeMatch = /\/games\/(\d{3,20})/i.exec(value)
  const numeric = /^\d{3,20}$/.test(value) ? value : ''
  return {
    placeId: numeric || placeMatch?.[1] || '',
    linkCode: linkMatch?.[1] ?? ''
  }
}

function normalizeTarget(req: LaunchRequest): Target {
  const parsed = parsePlaceInput(req.placeId)
  let placeId = parsed.placeId
  let linkCode = parsed.linkCode
  let vip = !!req.vip
  let jobId = (req.jobId ?? '').trim()

  if (jobId) {
    const jobLink = /[?&]privateServerLinkCode=([^&\s]+)/i.exec(jobId)
    if (jobLink) {
      linkCode = jobLink[1]!
      vip = true
      jobId = ''
    } else if (jobId.startsWith('http')) {
      const placeFromJob = /\/games\/(\d{3,20})/i.exec(jobId)
      if (placeFromJob && !placeId) placeId = placeFromJob[1]!
      jobId = ''
    }
  }

  if (linkCode) vip = true
  return { placeId, jobId, linkCode, vip, followUserId: (req.followUserId ?? '').trim() }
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
    if (this.protocolChecked !== null) return this.protocolChecked
    try {
      await execFileAsync('reg', ['query', 'HKCR\\roblox-player\\shell\\open\\command'], {
        windowsHide: true,
        timeout: 5000
      })
      this.protocolChecked = true
    } catch {
      this.protocolChecked = false
    }
    return this.protocolChecked
  }

  private async accessCodeFor(session: RobloxSession, placeId: string, linkCode: string): Promise<string> {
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
      launchUrl = `${ROBLOX.assetGame}/game/PlaceLauncher.ashx?request=RequestPrivateGame&placeId=${
        target.placeId
      }&accessCode=${encodeURIComponent(target.accessCode || target.linkCode)}&linkCode=${encodeURIComponent(
        target.linkCode
      )}`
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
    if (!target.placeId && !target.followUserId) {
      throw new Error('Enter a valid Place ID, game link, or VIP server link')
    }
    if (!(await this.isProtocolRegistered())) {
      throw new Error('Roblox is not installed (roblox-player protocol is missing). Install the Roblox Player first.')
    }
    if (settings.multiInstance) await this.mutex.start()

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
        await shell.openExternal(url)
        this.accounts.markLaunched(record.id)
        recordActivity('info', `Launched @${record.username}`, record.username)
        results.push({ accountId: record.id, username: record.username, ok: true, message: 'Launched' })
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
    const session = this.accounts.sessionFor(record.id)
    const ticket = await session.authenticationTicket()
    let accessCode = ''
    if (target.vip && target.linkCode) {
      accessCode = await this.accessCodeFor(session, target.placeId, target.linkCode)
    }
    const url = this.buildUrl(ticket, { ...target, accessCode }, record.browserTrackerId)
    await clipboard.writeText(url)
    recordActivity('warn', `Copied a rbx-player link for @${record.username}`, record.username)
  }
}
