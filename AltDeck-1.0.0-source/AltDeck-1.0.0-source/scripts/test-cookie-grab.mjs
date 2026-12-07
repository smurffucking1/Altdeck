import { _electron as electron } from 'playwright-core'
import { resolve } from 'node:path'

const root = resolve(process.cwd())
const cookie = `_|WARNING:-DO-NOT-SHARE-THIS.${'G'.repeat(120)}`

const app = await electron.launch({
  args: ['tools/cookie-grab/main.cjs'],
  cwd: root,
  env: { ...process.env, COOKIE_GRAB_TEST: '1' }
})

const page = await app.firstWindow()
await page.waitForURL(/roblox\.com/, { timeout: 25000 })

const surface = await page.evaluate(() => ({
  pkc: typeof window.PublicKeyCredential,
  cred: typeof navigator.credentials
}))
if (surface.pkc !== 'undefined' || surface.cred !== 'undefined') {
  throw new Error(`WebAuthn not suppressed: ${JSON.stringify(surface)}`)
}

const exited = new Promise((resolveExit) => app.process().once('exit', resolveExit))

await page.evaluate((value) => {
  document.cookie = `.ROBLOSECURITY=${value}; domain=.roblox.com; path=/; secure; samesite=lax`
}, cookie)

await Promise.race([
  exited,
  new Promise((_, reject) => setTimeout(() => reject(new Error('grabber did not exit')), 20000))
])

const clipboardText = await app.evaluate(async ({ clipboard }) => await clipboard.readText())
if (clipboardText !== cookie) {
  throw new Error(`clipboard mismatch: got ${clipboardText.slice(0, 40)}…`)
}

console.log('COOKIE GRABBER OK')
