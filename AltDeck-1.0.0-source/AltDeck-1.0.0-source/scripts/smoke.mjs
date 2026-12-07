import { _electron as electron } from 'playwright-core'
import { mkdirSync, rmSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(process.cwd())
const dataDir = join(root, '.smoke-data')
if (existsSync(dataDir)) rmSync(dataDir, { recursive: true, force: true })
mkdirSync(dataDir, { recursive: true })
mkdirSync(join(root, 'screenshots'), { recursive: true })

const password = 'correct-horse-battery-staple'
const nextPassword = 'correct-horse-battery-staple-v2'

const app = await electron.launch({
  args: ['.'],
  cwd: root,
  env: { ...process.env, ALTDECK_USER_DATA: dataDir, NODE_ENV: 'production' }
})

const page = await app.firstWindow()
const errors = []
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(`console: ${message.text()}`)
})
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))

const shot = async (name) => {
  await page.waitForTimeout(320)
  await page.screenshot({ path: join(root, 'screenshots', `${name}.png`) })
}

try {
  await page.waitForSelector('text=Create your vault', { timeout: 20000 })
  await shot('01-create-vault')

  await page.getByPlaceholder('At least 8 characters').fill(password)
  await page.getByPlaceholder('Repeat password').fill(password)
  await page.getByRole('button', { name: /Create vault/i }).click()

  await page.waitForSelector('text=Add your first account', { timeout: 20000 })
  await shot('02-empty-vault')

  // Add-account dialog: sign-in flow first
  await page.getByRole('button', { name: /^Add account$/ }).first().click()
  await page.waitForSelector('text=Sign in with Roblox')
  await shot('03-signin')

  await page.locator('.modal-foot .btn-primary').click()
  const loginWindow = await app.waitForEvent('window', { timeout: 25000 })
  await loginWindow.waitForURL(/roblox\.com/, { timeout: 25000 })
  const surface = await loginWindow.evaluate(() => ({
    pkc: typeof window.PublicKeyCredential,
    cred: typeof navigator.credentials
  }))
  if (surface.pkc !== 'undefined' || surface.cred !== 'undefined') {
    throw new Error(`WebAuthn was not suppressed: ${JSON.stringify(surface)}`)
  }
  await loginWindow.waitForTimeout(1200)
  await loginWindow.screenshot({ path: join(root, 'screenshots', '03c-login-window.png') })
  await loginWindow.close()

  await page.waitForSelector('.modal-foot .btn-primary:not([disabled])', { timeout: 20000 })

  // Cookie capture path: a cookie set inside the isolated window is picked up,
  // the window closes on its own, and the main process tries to validate it.
  await page.locator('.modal-foot .btn-primary').click()
  const captureWindow = await app.waitForEvent('window', { timeout: 25000 })
  await captureWindow.waitForURL(/roblox\.com/, { timeout: 25000 })
  const closed = captureWindow.waitForEvent('close', { timeout: 25000 })
  await captureWindow.evaluate(() => {
    document.cookie = `.ROBLOSECURITY=_|WARNING:-DO-NOT-SHARE-THIS.${'C'.repeat(120)}; domain=.roblox.com; path=/; secure; samesite=lax`
  })
  await closed
  await page.waitForSelector('.modal .gate-error', { timeout: 25000 })
  await shot('03d-login-capture-error')
  await page.getByRole('button', { name: /^Cancel$/ }).click()

  // Cookie tab: invalid cookie is rejected
  await page.getByRole('button', { name: /^Add account$/ }).first().click()
  await page.getByRole('tab', { name: /Paste cookie/i }).click()
  await page.waitForSelector('text=Cookie value(s)')
  await page.locator('.modal textarea').first().fill('not-a-real-cookie'.repeat(8))
  await shot('03-add-account')
  await page.locator('.modal-foot .btn-primary').click()
  await page.waitForSelector('.modal .gate-error', { timeout: 25000 })
  await shot('03b-add-error')
  await page.getByRole('button', { name: /^Cancel$/ }).click()

  // Settings: theme + password change + device unlock
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.waitForSelector('text=Appearance')
  await shot('04-settings')
  await page.getByRole('button', { name: 'dark', exact: true }).click()
  await page.waitForTimeout(250)
  await shot('04b-settings-dark')

  await page.getByRole('button', { name: 'Launcher' }).click()
  await shot('05-settings-launcher')

  const multiSwitch = page.getByRole('switch', { name: /Allow multiple Roblox clients/i })
  await multiSwitch.click()
  await page.waitForTimeout(1400)
  const infoWithMutex = await page.evaluate(() => window.altdeck.app.info())
  if (!infoWithMutex.multiInstanceActive) throw new Error('Multi-instance helper did not start')
  await multiSwitch.click()
  await page.waitForTimeout(400)

  await page.getByRole('button', { name: 'Security' }).click()
  await shot('06-settings-security')

  await page.getByLabel('Current password').fill(password)
  await page.getByLabel('New password', { exact: true }).fill(nextPassword)
  await page.getByLabel('Confirm', { exact: true }).fill(nextPassword)
  await page.getByRole('button', { name: /Update password/i }).click()
  await page.waitForTimeout(1500)

  const rememberSwitch = page.getByRole('switch', { name: /Remember on this device/i })
  await rememberSwitch.click()
  await page.waitForTimeout(800)
  const statusAfterRemember = await page.evaluate(() => window.altdeck.vault.status())
  if (!statusAfterRemember.remembered) throw new Error('Device key was not stored')

  // Automation API
  await page.getByRole('button', { name: 'Automation' }).click()
  await page.getByRole('switch', { name: /Enable local automation API/i }).click()
  await page.waitForTimeout(900)
  const token = await page.evaluate(() => window.altdeck.settings.getApiToken())
  const health = await fetch('http://127.0.0.1:7953/v1/health')
  if (health.status !== 200) throw new Error(`Local API health failed: ${health.status}`)
  const unauthorized = await fetch('http://127.0.0.1:7953/v1/accounts')
  if (unauthorized.status !== 401) throw new Error('Local API accepted an unauthenticated request')
  const authorized = await fetch('http://127.0.0.1:7953/v1/accounts', {
    headers: { Authorization: `Bearer ${token}` }
  })
  if (authorized.status !== 200) throw new Error(`Local API accounts failed: ${authorized.status}`)
  await shot('06b-settings-automation')
  await page.getByRole('button', { name: 'Close' }).click()

  // Command palette
  await page.keyboard.press('Control+k')
  await page.waitForSelector('.palette')
  await shot('07-command-palette')
  await page.keyboard.press('Escape')

  // Lock → device unlock proves DPAPI round-trip
  await page.getByRole('button', { name: 'Lock vault' }).click()
  await page.waitForSelector('text=Welcome back', { timeout: 15000 })
  await shot('08-locked')
  await page.getByRole('button', { name: /Unlock with this device/i }).click()
  await page.waitForSelector('text=All accounts', { timeout: 20000 })

  // Lock → password unlock proves re-encryption after password change
  await page.getByRole('button', { name: 'Lock vault' }).click()
  await page.waitForSelector('text=Welcome back', { timeout: 15000 })
  await page.getByPlaceholder('Enter password').fill(nextPassword)
  await page.getByRole('button', { name: /^Unlock$/ }).click()
  await page.waitForSelector('text=All accounts', { timeout: 20000 })
  await shot('09-unlocked')

  // Reload proves persistence
  await page.getByRole('button', { name: 'Lock vault' }).click()
  await page.reload()
  await page.waitForSelector('text=Welcome back', { timeout: 20000 })

  // Recovery path preserves the old vault and lets the user start clean
  await page.getByRole('button', { name: /Forgot the password/i }).click()
  await page.locator('.modal-foot .btn-danger').click()
  await page.waitForSelector('text=Create your vault', { timeout: 20000 })
  const preserved = (await import('node:fs')).readdirSync(dataDir).filter((name) => name.startsWith('vault.altdeck.old-'))
  if (preserved.length === 0) throw new Error('Vault reset did not preserve the old file')
  await shot('18-reset')

  console.log('SMOKE OK')
  console.log('errors:', errors.length ? errors : 'none')
} catch (error) {
  await shot('99-failure')
  console.error('SMOKE FAILED:', error.message)
  console.error('errors:', errors)
  process.exitCode = 1
} finally {
  await app.close().catch(() => {})
}
