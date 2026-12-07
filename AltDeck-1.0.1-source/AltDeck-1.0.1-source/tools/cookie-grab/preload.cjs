const { contextBridge, webFrame } = require('electron')

// The disposable window is for the password flow; suppress Windows Hello
// passkey prompts before Roblox boots.
try {
  contextBridge.executeInMainWorld({
    func: () => {
      const g = globalThis
      try {
        if (g.navigator) {
          Object.defineProperty(g.navigator, 'credentials', {
            configurable: true,
            enumerable: false,
            get: () => undefined
          })
        }
      } catch {}
      try {
        delete g.PublicKeyCredential
      } catch {}
      try {
        delete g.AuthenticatorAssertionResponse
      } catch {}
      try {
        delete g.AuthenticatorAttestationResponse
      } catch {}
    }
  })
} catch {
  /* cosmetic only */
}

// Let clicks through Roblox's cookie-consent scrim so the login button works
// without deciding consent first. The banner itself stays interactive.
try {
  webFrame.insertCSS('.cookie-banner-bg { pointer-events: none !important; }')
} catch {
  /* cosmetic only */
}
