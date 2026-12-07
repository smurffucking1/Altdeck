import { _electron as electron } from 'playwright-core'
import { mkdirSync, rmSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

const root = resolve(process.cwd())
const dataDir = join(root, '.visual-data')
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
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(`console: ${message.text()}`)
})
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))

const shot = async (name) => {
  await page.waitForTimeout(350)
  await page.screenshot({ path: join(root, 'screenshots', `${name}.png`) })
}

try {
  await page.waitForSelector('text=Welcome back', { timeout: 20000 })
  await shot('10-unlock-dark')

  await page.getByPlaceholder('Enter password').fill(password)
  await page.getByRole('button', { name: /^Unlock$/ }).click()
  await page.waitForSelector('.account-row', { timeout: 30000 })
  await page.waitForTimeout(800)
  await shot('11-accounts-dark')

  await page.locator('.account-row').nth(0).click()
  await page.waitForTimeout(250)
  await shot('12-account-detail')

  await page.locator('.search-box input').fill('storage')
  await shot('13-search')
  await page.locator('.search-box input').fill('')

  await page.getByRole('button', { name: 'Activity' }).click()
  await shot('14-activity')
  await page.getByRole('button', { name: /All accounts/ }).click()

  await page.keyboard.press('Control+k')
  await page.waitForSelector('.palette')
  await shot('15-palette-dark')
  await page.keyboard.press('Escape')

  // Passwords tab: masked list, manual save, bulk import
  await page.getByRole('button', { name: /Passwords/ }).click()
  await page.waitForSelector('text=never rendered in this window', { timeout: 10000 })
  await shot('19-passwords')

  await page.getByRole('button', { name: 'Save password for @builderman' }).click()
  await page.getByPlaceholder('Enter the Roblox password').fill('test-password-123')
  await page.getByPlaceholder('Repeat the password').fill('test-password-123')
  await shot('19b-password-editor')
  await page.getByRole('button', { name: 'Save password', exact: true }).click()
  await page.waitForTimeout(700)

  await page.getByRole('button', { name: /Import list/i }).click()
  await page.locator('.modal textarea').fill('Shedletsky:imported-pass-1\nJane:imported-pass-2')
  await page.getByRole('button', { name: 'Import', exact: true }).click()
  await page.waitForSelector('.import-result', { timeout: 10000 })
  await shot('19c-password-import')
  await page.getByRole('button', { name: /^Cancel$/ }).click()

  await page.getByRole('button', { name: /All accounts/ }).click()
  await page.waitForTimeout(300)

  await page.getByRole('button', { name: 'Settings' }).click()
  await page.getByRole('button', { name: 'light', exact: true }).click()
  await page.getByRole('button', { name: 'Close' }).click()
  await page.waitForTimeout(400)
  await shot('16-accounts-light')

  await page.locator('.account-row').nth(0).click()
  await page.getByRole('button', { name: 'Server browser' }).click()
  await page.waitForSelector('.modal', { timeout: 15000 })
  await page.waitForTimeout(1800)
  await shot('17-server-browser')
  await page.getByRole('button', { name: 'Close' }).click()

  console.log('VISUAL OK')
  console.log('errors:', errors.length ? errors : 'none')
} catch (error) {
  await shot('99-visual-failure')
  console.error('VISUAL FAILED:', error.message)
  console.error('errors:', errors)
  process.exitCode = 1
} finally {
  await app.close().catch(() => {})
}
