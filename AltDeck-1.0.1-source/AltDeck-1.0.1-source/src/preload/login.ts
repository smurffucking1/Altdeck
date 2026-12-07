import { contextBridge, webFrame } from 'electron'

/**
 * Runs before any Roblox script in the disposable sign-in window.
 *
 * Roblox offers "Sign in with a passkey" when the browser exposes WebAuthn.
 * That flow never submits a password, and on Windows it can pop Windows Hello
 * repeatedly. This window exists specifically for the password flow, so remove
 * the WebAuthn surface before the page boots. It affects only this window.
 */
try {
  contextBridge.executeInMainWorld({
    func: () => {
      const g = globalThis as unknown as {
        navigator?: object
        PublicKeyCredential?: unknown
        AuthenticatorAssertionResponse?: unknown
        AuthenticatorAttestationResponse?: unknown
      }
      try {
        if (g.navigator) {
          Object.defineProperty(g.navigator, 'credentials', {
            configurable: true,
            enumerable: false,
            get: () => undefined
          })
        }
      } catch {
        /* ignore */
      }
      try {
        delete g.PublicKeyCredential
      } catch {
        /* ignore */
      }
      try {
        delete g.AuthenticatorAssertionResponse
      } catch {
        /* ignore */
      }
      try {
        delete g.AuthenticatorAttestationResponse
      } catch {
        /* ignore */
      }
    }
  })
} catch {
  /* If Electron changes the API, sign-in still works; it may show passkey UI. */
}

/**
 * Roblox's cookie banner renders a full-viewport scrim (`.cookie-banner-bg`)
 * that swallows clicks on the login form. Keep the banner and its buttons, but
 * let clicks reach the form so the window is usable without deciding consent
 * first.
 */
try {
  webFrame.insertCSS(`
    .cookie-banner-bg { pointer-events: none !important; }
  `)
} catch {
  /* cosmetic only */
}

