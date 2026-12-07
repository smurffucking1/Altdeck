# Cookie grabber

A tiny standalone helper that does what the DevTools **Application → Cookies** tab does, without an
extension and without opening AltDeck.

It opens a disposable Roblox login window. Once Roblox sets `.ROBLOSECURITY`, the helper:

- copies the cookie to your clipboard,
- prints it to the terminal (so you can copy it from there if needed),
- clears the disposable browser session and closes.

## Run

Double-click `grab-cookie.cmd` in the `altdeck` folder, or:

```powershell
cd <path-to-altdeck>
npm run cookie-grab
```

Sign in normally in the window that opens. The window closes automatically after the session is
captured.

## Why no console one-liner?

`.ROBLOSECURITY` is `HttpOnly`. Page JavaScript — including the DevTools Console — cannot read it.
A privileged browser context can, which is exactly what this helper is: Electron's session API,
equivalent to the DevTools Application tab.

## Safety

- The cookie grants full control of the account. Never paste it into Discord, a “verifier”, or any
  site other than AltDeck.
- This helper does not auto-clear your clipboard after it exits. Clear it when you are done.
- It uses an in-memory session partition and clears it on exit. It never touches your normal browser.
- Passkey prompts and the cookie-consent click-blocker are suppressed in this window so the password
  form is usable.
