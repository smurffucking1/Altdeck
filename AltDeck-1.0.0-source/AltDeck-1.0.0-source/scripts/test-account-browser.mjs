import { _electron as electron } from 'playwright-core'
import { mkdirSync, rmSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

const root = resolve(process.cwd())
const dataDir = join(root, '.browser-test-data')
const password = 'demo-vault-password'

if (existsSync(dataDir)) rmSync(dataDir, { recursive: true, force: true })
execFileSync(process.execPath, [join(root, 'scripts', 'make-fixture.mjs'), dataDir, password], {
  stdio: 'inherit'
})
mkdirSync(join(root, 'screenshots'), { recursive: true })

const app = await electron.launch({
  args: ['.'],
  cwd: root,
  env: { ...process.env, ALTDECK_USER_DATA: dataDir, NODE_ENV: 'production' }
})
const page = await app.firstWindow()
const errors = []
page.on('pageerror', (error) => errors.push(error.message))

const cookieInBrowserSession = async () =>
  app.evaluate(async ({ session }) => {
    const cookies = await session
      .fromPartition('altdeck-browser-acc-1')
      .cookies.get({ url: 'https://www.roblox.com' })
    return cookies.find((cookie) => cookie.name === '.ROBLOSECURITY')?.value ?? null
  })

try {
  await page.waitForSelector('text=Welcome back', { timeout: 20000 })
  await page.getByPlaceholder('Enter password').fill(password)
  await page.getByRole('button', { name: /^Unlock$/ }).click()
  await page.waitForSelector('.account-row', { timeout: 30000 })

  const browserWindowPromise = app.waitForEvent('window', { timeout: 25000 })
  await page.getByRole('button', { name: 'Open browser as @Roblox' }).click()
  const browserWindow = await browserWindowPromise
  await browserWindow.waitForURL(/roblox\.com/, { timeout: 25000 })
  await browserWindow.waitForTimeout(1200)

  const seeded = await cookieInBrowserSession()
  if (!seeded || !seeded.startsWith('_|WARNING')) throw new Error('Cookie was not seeded into the browser session')
  console.log('browser URL:', browserWindow.url())
  console.log('cookie seeded: yes')

  await browserWindow.screenshot({ path: join(root, 'screenshots', '21-account-browser.png') })
  await browserWindow.close()
  await page.waitForTimeout(1500)
  const cleared = await cookieInBrowserSession()
  if (cleared !== null) throw new Error('Browser session cookie was not cleared on close')
  console.log('session cleared: yes')

  // Locking the vault must close any open account browser.
  const secondWindowPromise = app.waitForEvent('window', { timeout: 25000 })
  await page.getByRole('button', { name: 'Open browser as @Roblox' }).click()
  const secondWindow = await secondWindowPromise
  await secondWindow.waitForURL(/roblox\.com/, { timeout: 25000 })
  const closed = secondWindow.waitForEvent('close', { timeout: 15000 })
  await page.getByRole('button', { name: 'Lock vault' }).click()
  await closed
  console.log('lock closes browser: yes')

  console.log('ACCOUNT BROWSER OK')
  console.log('errors:', errors.length ? errors : 'none')
} catch (error) {
  console.error('ACCOUNT BROWSER FAILED:', error.message)
  console.error('errors:', errors)
  process.exitCode = 1
} finally {
  await Promise.race([
    app.close().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 5000))
  ])
  if (existsSync(dataDir)) rmSync(dataDir, { recursive: true, force: true })
  process.exit(process.exitCode ?? 0)
}
