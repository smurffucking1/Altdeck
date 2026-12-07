import { spawn, type ChildProcess } from 'node:child_process'
import { app } from 'electron'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SINGLETON_MUTEX, SINGLETON_MUTEX_LEGACY } from '../../shared/constants'
import { logger, recordActivity } from '../logger'

const SCRIPT = `$ErrorActionPreference = 'SilentlyContinue'
# Roblox calls CreateMutex() on these names and treats ERROR_ALREADY_EXISTS as
# "another client is running". Owning the objects keeps them alive and puts
# subsequent clients into non-singleton mode. Start with Roblox closed so the
# helper can claim the names first.
$h1 = [System.Threading.Mutex]::new($true, '${SINGLETON_MUTEX_LEGACY}')
$h2 = [System.Threading.Mutex]::new($true, '${SINGLETON_MUTEX}')
while ($true) { Start-Sleep -Seconds 3600 }
`

/**
 * Multi-instance support without native modules or memory injection: a hidden
 * PowerShell process holds the named singleton handles for the app's lifetime.
 */
export class MutexHolder {
  private child: ChildProcess | null = null
  private starting = false

  get active(): boolean {
    return this.child !== null && this.child.exitCode === null && !this.child.killed
  }

  async start(): Promise<boolean> {
    if (this.active) return true
    if (this.starting) return false
    this.starting = true

    try {
      const dir = join(app.getPath('userData'), 'runtime')
      mkdirSync(dir, { recursive: true })
      const scriptPath = join(dir, 'singleton.ps1')
      if (!existsSync(scriptPath)) {
        writeFileSync(scriptPath, SCRIPT, { encoding: 'utf8' })
      }

      this.child = spawn(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath],
        { windowsHide: true, stdio: 'ignore' }
      )

      this.child.on('exit', (code) => {
        logger.warn(`Multi-instance helper exited (${code})`)
        this.child = null
      })
      this.child.on('error', (error) => {
        logger.error(`Multi-instance helper failed: ${String(error)}`)
        this.child = null
      })

      recordActivity('info', 'Multi-instance helper started')
      // Give the Win32 objects a moment to exist before the first launch.
      await new Promise((resolve) => setTimeout(resolve, 450))
      return this.active
    } catch (error) {
      logger.error(`Could not start multi-instance helper: ${String(error)}`)
      return false
    } finally {
      this.starting = false
    }
  }

  stop(): void {
    if (!this.child) return
    try {
      this.child.kill()
    } catch {
      /* best effort */
    }
    this.child = null
  }
}
