# Security model

AltDeck stores credentials that give full control of Roblox accounts. This document describes what
is protected, what is not, and the reasoning behind the implementation. It is written for users who
want to verify the claims and for contributors who want to change the code safely.

## Threat model

| Threat | Mitigation | Residual risk |
| --- | --- | --- |
| Another user or a stolen backup reads the vault | scrypt (N=131072, r=8, p=1) + AES-256-GCM | Weak vault passwords remain weak; use 12+ characters |
| Malware reads files | Same as above; device key is DPAPI-bound | Malware running as you can wait for an unlock or read process memory |
| A malicious website/XSS reaches secrets | Sandboxed renderer, no Node, strict CSP, fixed IPC allowlist, secrets never sent to the renderer | A compromised bundled dependency executes in the renderer, but still cannot read the vault |
| A rogue local process calls the API | API off by default, loopback only, bearer token, launch double opt-in | Anything running as your Windows user can read the token if it also reads the vault's memory/files |
| Shoulder-surfing / unattended app | Idle auto-lock, Windows lock-screen/suspend triggers, explicit lock | Screenshots taken before lock |
| Clipboard theft of a copied cookie/password | Confirmation dialog, 60-second auto-clear if unchanged | Clipboard history tools may capture it first |
| Cookie leaked through logs | Pattern redaction; activity messages never include secrets | Third-party crash handlers are not used |
| A saved password is exposed | Stored only inside the AES-GCM vault; never sent to the renderer | Any process that can unlock the vault can read it; password saving is optional |
| A shared `rbx-player` link is abused | Developer mode + explicit warnings; link copying is not part of normal flow | Once shared, it is the account |

## Vault format

```
{
  "format": "altdeck.vault",
  "version": 1,
  "kdf": { "name": "scrypt", "N": 131072, "r": 8, "p": 1, "salt": "<base64 16 bytes>" },
  "cipher": "aes-256-gcm",
  "iv": "<base64 12 bytes>",
  "tag": "<base64 16 bytes>",
  "data": "<base64 ciphertext>",
  "updatedAt": "..."
}
```

- Key: `scrypt(password.normalize("NFKC"), salt, 32, { N, r, p, maxmem: 512MiB })`.
- AAD: `altdeck.vault:1:scrypt:<N>:<r>:<p>:<salt>`. Changing any KDF parameter breaks
  authentication instead of silently weakening the vault.
- Fresh random IV for every save. A failed GCM tag is reported as "Incorrect password".
- `parseEnvelope` validates the magic, version, cipher, KDF bounds (N between 2^15 and 2^20, r
  between 8 and 32, p between 1 and 8, exact salt length) before deriving a key. This prevents an
  attacker from replacing the header with a cheap KDF.
- The vault key lives only in the main process. `lock()` overwrites the key buffer with zeroes and
  drops the decrypted document. JavaScript strings may remain in memory until GC — a known
  limitation of the runtime, not of the file format.

The document contains accounts (including cookies), groups, and the local-API token. The file is
written with mode `0600` on POSIX and lives under the user's `%APPDATA%\AltDeck` on Windows, which is
ACL-protected for that user by default. Saves are atomic: write `.tmp`, fsync-by-rename, keep one
`.bak`.

## Device unlock

When enabled, the vault key is wrapped with Electron `safeStorage.encryptStringAsync`, which uses
Windows DPAPI under the current user. The wrapper is stored in `device.key` together with a
fingerprint derived from the vault salt. If the vault password changes, the salt changes and the
old device key is rejected; a new one is written only if the user still has device unlock enabled.

This is convenience with a clear trade-off: anyone who can use your Windows session can unlock the
vault. Keep it off on shared machines.

## Account browser

The "Open browser" action starts a dedicated `BrowserWindow` for one account. It is treated as an
untrusted remote page:

- unique in-memory session partition per account; the app's default session is untouched,
- `.ROBLOSECURITY` is written into that partition with `session.cookies.set` before navigation,
- no preload, `contextIsolation`, `sandbox`, no Node integration,
- all permissions and downloads denied,
- top-level navigation is limited to `https://*.roblox.com`; other HTTPS links are handed to the
  system browser,
- closing the window (or locking the vault) clears cookies, storage, and cache for that partition,
- the session's cookie is polled every five seconds; if Roblox rotates it, the vault copy is updated,
  and the final value is captured before the partition is cleared.

## Sign-in window and credential capture

Adding an account through Roblox sign-in uses a dedicated `BrowserWindow`:

- A fresh in-memory session partition (`altdeck-login-<uuid>`) is created for every attempt. The main
  window's session never receives a Roblox cookie, and accounts cannot bleed into one another.
- The window has `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, and a minimal
  preload whose only job is to remove `navigator.credentials`/`PublicKeyCredential` before page
  scripts run, so Roblox presents the password form instead of a Windows Hello passkey prompt. The
  preload has no Node access, no IPC bridge, and injects no application code. The Roblox page runs as
  an ordinary web page.- Permissions are denied, downloads are blocked, popups are denied (Roblox links load in the same
  window), and top-level navigation is restricted to `https://*.roblox.com`.
- The session cookie is read with `session.cookies.get({ url: 'https://www.roblox.com' })` and
  matched to `.ROBLOSECURITY`. The window closes automatically once a non-empty cookie appears.
- If password saving is enabled, the main process inspects the body of the sign-in request to
  `auth.roblox.com/v2/login` (JSON or form encoded) and records `cvalue`/`username` and `password`.
  This is best-effort: passkey, SSO, or QR sign-ins produce no password, and the app still keeps the
  cookie. No DOM script, keyboard hook, or browser extension is used.
- Passwords are handled only in the main process, stored in the encrypted vault, and never returned
  to the renderer. The UI only learns `hasPassword`.
- When the window closes, the partition's storage and cache are cleared and the partition is
  discarded.

The **Passwords** tab only receives `hasPassword` and `passwordUpdatedAt`. Manually setting or
importing a password sends the plaintext to the main process once; it is encrypted immediately, never
logged, and never returned to the renderer. Copying a stored password requires confirmation and uses
the same 60-second clipboard clear. The import dialog clears its text after a clean import.

Trade-off: storing passwords increases the impact of a vault compromise. Password saving is on by
default to match classic account managers, but it can be disabled globally in **Settings →
Security** or per sign-in. Copying a saved password requires an explicit confirmation and clears the
clipboard after 60 seconds.

## Process isolation

- `app.enableSandbox()` and `webPreferences.sandbox = true`, `contextIsolation = true`,
  `nodeIntegration = false`, `webviewTag` not enabled.
- The renderer loads only local files in production. `will-navigate` is prevented. Window opens are
  denied; `https://*.roblox.com` links are passed to the system browser after protocol/host checks.
- CSP is applied as a meta tag and as a response header:
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:
  https://*.rbxcdn.com https://*.roblox.com; connect-src 'self' + loopback; object-src 'none';
  frame-ancestors 'none'`.
- No preload `require` of arbitrary modules; only `contextBridge`/`ipcRenderer`.
- All permission requests and permission checks are denied. The renderer never needs camera,
  microphone, geolocation, notifications, or clipboard read.

## IPC surface

The preload exposes a typed object (`window.altdeck`). Every method maps to one fixed channel. Main
validates arguments and enforces constraints:

- `accounts:copyCookie` refuses without `acknowledge === true`.
- `roblox:copyJoinLink` refuses unless Developer Mode is enabled.
- `backup:exportPlaintext` refuses without explicit confirmation and opens the save dialog in main.
- `app:openExternal` accepts only `https:` URLs on `roblox.com` or a subdomain.
- Account projections sent to the renderer exclude `cookie` and `password`; only `hasPassword` is
  exposed.
- The renderer cannot read or write files and cannot spawn processes.

## Roblox session handling

- One `RobloxSession` per account. It owns its cookie and CSRF cache; nothing is shared.
- `Set-Cookie` is parsed only for `.ROBLOSECURITY`, and the new value is persisted to the vault
  immediately when Roblox rotates it.
- Tickets are short-lived and never persisted or sent to the renderer.
- Launching uses the official `roblox-player:` protocol. AltDeck does not inject into a running
  client, patch its memory, or modify its installation.
- Multi-instance holds named kernel objects in a hidden PowerShell process. It does not require
  elevation, drivers, or DLL injection. It may still be considered a grey area by Roblox; see the
  warning in the UI.

## Local API

- `createServer(...).listen(port, '127.0.0.1')` — no external interface.
- Bearer token compared with `timingSafeEqual`; 120 requests/minute per remote address.
- Request bodies capped at 64 KiB; JSON only; no CORS headers.
- The API returns metadata only. It cannot reveal cookies or passwords.
- `/v1/launch` requires `localApiAllowLaunch` in addition to the token.
- The token is created lazily inside the encrypted vault and can be regenerated (which invalidates
  old clients).

## Logging

`recordActivity` and the file logger redact:

- `.ROBLOSECURITY=...` and cookie-looking values,
- `rbx-authentication-ticket` headers,
- JSON `"cookie": "..."`,
- `_|WARNING:-DO-NOT-SHARE...` values,
- `password/token/secret: value` patterns.

Activity events contain usernames, actions, and error messages — never cookies, tickets, or
passwords. Logs are capped at 2 MiB and rotated to `app.log.old`.

## Known gaps

- JavaScript cannot guarantee zeroization of strings; the decrypted document may linger in memory
  until garbage collection.
- Password capture depends on the login request still being inspectable by Electron's webRequest API.
  If Roblox changes the endpoint or switches to a flow that does not submit a password to that URL,
  only the cookie is stored.
- Device unlock intentionally allows silent unlock for the Windows user.
- The app does not defend against a compromised Roblox client, a malicious dependency, or an
  attacker with debugger access to the Electron process.
- Roblox endpoints are undocumented. A change can break validation or launching; the error messages
  are surfaced but the app cannot fix the server side.
- No code signing is configured in this repository. Builds you distribute should be signed.
- The packaged app does not ship an auto-updater; update manually and verify hashes.

## Reporting

Open a private security advisory or contact the maintainer rather than filing a public issue with
exploit details. Please include the version, reproduction steps, and impact. Do not include real
cookies or account identifiers in reports.
