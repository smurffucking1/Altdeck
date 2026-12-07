import { _electron as electron } from 'playwright-core'
import { mkdirSync, rmSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'

const root = resolve(process.cwd())
const exe = join(root, 'release', 'win-unpacked', 'AltDeck.exe')
const dataDir = join(root, '.smoke-data-packaged')

if (!existsSync(exe)) {
  console.error('Build the installer first: npm run dist')
  process.exit(1)
}
if (existsSync(dataDir)) rmSync(dataDir, { recursive: true, force: true })
mkdirSync(dataDir, { recursive: true })

const app = await electron.launch({
  executablePath: exe,
  env: { ...process.env, ALTDECK_USER_DATA: dataDir }
})
const page = await app.firstWindow()
const errors = []
page.on('pageerror', (error) => errors.push(error.message))

try {
  await page.waitForSelector('text=Create your vault', { timeout: 25000 })
  await page.getByPlaceholder('At least 8 characters').fill('packaged-test-password')
  await page.getByPlaceholder('Repeat password').fill('packaged-test-password')
  await page.getByRole('button', { name: /Create vault/i }).click()
  await page.waitForSelector('text=Add your first account', { timeout: 25000 })
  await page.screenshot({ path: join(root, 'screenshots', '20-packaged.png') })

  // The login preload and isolated window must survive packaging.
  await page.getByRole('button', { name: /^Add account$/ }).first().click()
  await page.waitForSelector('text=Sign in with Roblox')
  await page.locator('.modal-foot .btn-primary').click()
  const loginWindow = await app.waitForEvent('window', { timeout: 25000 })
  await loginWindow.waitForURL(/roblox\.com/, { timeout: 25000 })
  const surface = await loginWindow.evaluate(() => ({
    pkc: typeof window.PublicKeyCredential,
    cred: typeof navigator.credentials
  }))
  if (surface.pkc !== 'undefined' || surface.cred !== 'undefined') {
    throw new Error(`Packaged WebAuthn suppression failed: ${JSON.stringify(surface)}`)
  }
  await loginWindow.close()
  console.log('PACKAGED LOGIN OK')
  console.log('PACKAGED OK')
  console.log('errors:', errors.length ? errors : 'none')
} catch (error) {
  console.error('PACKAGED FAILED:', error.message, errors)
  process.exitCode = 1
} finally {
  await Promise.race([
    app.close().catch(() => {}),
    new Promise((resolve) => setTimeout(resolve, 5000))
  ])
  process.exit(process.exitCode ?? 0)
}
