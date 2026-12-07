import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { logger } from '../logger'

const execFileAsync = promisify(execFile)

export interface RobloxProcess {
  pid: number
  trackerId: string | null
}

const POWERSHELL_ARGS = [
  '-NoProfile',
  '-NonInteractive',
  '-ExecutionPolicy',
  'Bypass',
  '-Command',
  `$p = Get-CimInstance Win32_Process -Filter "Name='RobloxPlayerBeta.exe'" | Select-Object ProcessId,CommandLine; if ($p) { @($p) | ConvertTo-Json -Compress }`
]

async function readProcesses(): Promise<RobloxProcess[]> {
  try {
    const { stdout } = await execFileAsync('powershell.exe', POWERSHELL_ARGS, {
      windowsHide: true,
      timeout: 12_000,
      maxBuffer: 2 * 1024 * 1024
    })
    const trimmed = stdout.trim()
    if (!trimmed) return []
    const parsed = JSON.parse(trimmed) as
      | { ProcessId: number; CommandLine?: string }
      | { ProcessId: number; CommandLine?: string }[]
    const list = Array.isArray(parsed) ? parsed : [parsed]
    return list.map((item) => {
      const match = /(?:^|\s)-b\s+(\d{6,})/i.exec(item.CommandLine ?? '')
      return { pid: item.ProcessId, trackerId: match?.[1] ?? null }
    })
  } catch (error) {
    logger.warn(`Process scan failed: ${String(error)}`)
    return []
  }
}

export class RobloxProcessTracker {
  private timer: NodeJS.Timeout | null = null
  private snapshot: RobloxProcess[] = []
  private listeners = new Set<(running: Record<string, number>) => void>()
  private running: Record<string, number> = {}

  start(intervalMs = 5000): void {
    if (this.timer) return
    const tick = async (): Promise<void> => {
      this.snapshot = await readProcesses()
      const next: Record<string, number> = {}
      for (const process of this.snapshot) {
        if (process.trackerId) next[process.trackerId] = process.pid
      }
      this.running = next
      for (const listener of this.listeners) listener(next)
    }
    void tick()
    this.timer = setInterval(() => void tick(), intervalMs)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  onUpdate(listener: (running: Record<string, number>) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  current(): Record<string, number> {
    return { ...this.running }
  }

  pidForTracker(trackerId: string): number | null {
    for (const process of this.snapshot) {
      if (process.trackerId === trackerId) return process.pid
    }
    return null
  }

  async killPid(pid: number): Promise<void> {
    try {
      await execFileAsync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true })
      this.markKilled(pid)
    } catch (error) {
      logger.warn(`Could not close Roblox pid ${pid}: ${String(error)}`)
    }
  }

  markKilled(pid: number): void {
    this.snapshot = this.snapshot.filter((process) => process.pid !== pid)
    for (const [tracker, processPid] of Object.entries(this.running)) {
      if (processPid === pid) delete this.running[tracker]
    }
    for (const listener of this.listeners) listener(this.running)
  }
}
