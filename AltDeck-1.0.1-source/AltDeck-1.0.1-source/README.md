hi creator here

send issues or suggestions to https://discord.gg/SA56PEFwaz

# AltDeck

A secure, modern Roblox account manager for Windows. Keep all of your alts in one encrypted
vault, launch any of them into the same game, and never touch a `.ROBLOSECURITY` string by hand
again.

![AltDeck — accounts](screenshots/11-accounts-dark.png)

| Settings | Server browser |
| --- | --- |
| ![Settings](screenshots/04b-settings-dark.png) | ![Server browser](screenshots/17-server-browser.png) |

| Passwords | Password import |
| --- | --- |
| ![Passwords](screenshots/19-passwords.png) | ![Import passwords](screenshots/19c-password-import.png) |

| Add account (Roblox sign-in) | Roblox window |
| --- | --- |
| ![Add account](screenshots/03-signin.png) | ![Roblox sign-in](screenshots/03c-login-window.png) |

> **Not affiliated with Roblox Corporation.** Roblox is a trademark of Roblox Corporation.
> AltDeck is an independent, open-source desktop tool.

---

## Quick start

In the source tree the prebuilt files live under `release/`; in a release package they sit next to
this README.

| File | What it is |
| --- | --- |
| `AltDeck-1.0.2-x64.exe` | Windows installer (unsigned) |
| `AltDeck-1.0.2-source.zip` | Complete MIT source, ready to build |
| `SHA256SUMS.txt` | Hashes for both files |
| `BUILDING.md` | Build, test, and packaging instructions |

- **Prebuilt:** verify the hash, then run the installer. Node.js is not required.
- **From source:** extract the source zip and follow [BUILDING.md](BUILDING.md).
- **Coming from RAM?** See [Migrating from RAM](#migrating-from-ic3w0lf22s-ram).

## Contents

- [Why this exists](#why-this-exists)
- [Feature map](#feature-map)
- [How account separation works](#how-account-separation-actually-works)
- [Security model](#security-model)
- [Install and run](#install-and-run)
- [Migrating from ic3w0lf22’s RAM](#migrating-from-ic3w0lf22s-ram)
- [Local automation API](#local-automation-api)
- [Development](#development)
- [Credits](#credits)

---

## Why this exists

[ic3w0lf22/Roblox-Account-Manager](https://github.com/ic3w0lf22/Roblox-Account-Manager) proved the
mechanics work: keep one cookie per account, exchange it for an authentication ticket, hand the
ticket to the desktop client, and hold the single-instance mutex so several clients can run.
That project is archived, Windows Forms based, and stores everything in one process.

AltDeck keeps the useful mechanics and rebuilds everything around them:

| Classic manager | AltDeck |
| --- | --- |
| DPAPI-only `AccountData.json` | scrypt + AES-256-GCM vault, optional DPAPI device unlock |
| WinForms UI, all secrets in one process | React UI in a sandboxed renderer; cookies never cross IPC |
| Settings and metadata mixed with secrets | Encrypted vault for accounts, plaintext file for non-secret preferences |
| Manual cookie juggling | Validation, avatars, bulk import, drag-and-drop |
| Basic list | Groups, tags, aliases, notes, pins, search, command palette |
| Flat server list | Server browser with player counts, ping, join-smallest |
| Always-on local API | Opt-in, loopback-only, bearer-token API (launch is a second opt-in) |

---

## Feature map

### Account separation and switching

- **Browser sign-in (recommended)** — AltDeck opens a separate, disposable Roblox window. Sign in normally
  (password, passkey, 2FA, captcha). When Roblox issues the session, AltDeck captures the cookie,
  validates it, closes the window, and encrypts it. Optionally the typed password is captured from
  the sign-in request and stored in the same encrypted vault.
- **Cookie import** — single or bulk (one per line), drag-and-drop a `.txt`, or paste a full
  `Cookie:` header. Every cookie is validated against Roblox before it is saved.
- **Per-account cookie sessions** — each account has its own `.ROBLOSECURITY`, its own CSRF token
  cache, and its own authentication ticket request. There is no shared cookie jar.
- **Profile hydration** — username, display name, user ID, and avatar are fetched after validation.
- **Launch anything** — numeric Place ID, full game URL, Job ID, legacy `?privateServerLinkCode=`
  links, and current `/share?code=…&type=Server` private-server invites (resolved for you).
- **Batch launch** — multi-select accounts and join them all with a configurable stagger.
- **Random server** — optionally pick a non-full public server for each launch.
- **Multi-instance** — a hidden helper holds `ROBLOX_singletonEvent` (and the legacy mutex) for the
  app's lifetime. Start AltDeck with Roblox fully closed so it can claim the objects. No injection,
  no patching, no native modules.
- **Open logged-in browser** — open a normal Roblox browser window authenticated as that account,
  without touching your main browser. Cookies are seeded from the vault, the session is isolated, and
  the window closes and clears itself when you close it or lock the vault.
- **Password manager tab** — masked entries, per-account copy, manual save/change, removal, and bulk
  import from `username:password` lines. Passwords are never rendered by the UI; copy is the only way
  to get one out.
- **Instance ownership** — each account gets a stable `BrowserTrackerID`, passed to the client as
  `-b`. AltDeck can show which account owns which PID and close only that client.
- **Rejoin safety** — optionally close the account's previous client before relaunching, avoiding
  "same account launched from a different device".

### Vault and safety

- **Encrypted vault** — scrypt (N=131072, r=8, p=1) derives a 256-bit key; AES-256-GCM encrypts
  the whole document. KDF parameters and the salt are authenticated as additional data, so they
  cannot be silently downgraded.
- **Optional saved passwords** — when you add an account through the sign-in window, AltDeck can
  capture the password you typed and store it in the same encrypted vault. It is captured from the
  login request inside the disposable window, never from your normal browser, and can be disabled
  globally or per sign-in.
- **Optional device unlock** — the derived key can be wrapped with Windows DPAPI
  (`safeStorage`, current Windows user) so the app can unlock without retyping the password.
- **Auto-lock** — on idle, Windows lock-screen, or suspend. Idle detection is driven by real input
  events, not background polling.
- **No recovery by design** — a forgotten vault password cannot be reset. Accounts are unaffected;
  their cookies can be re-added. The unlock screen offers a guarded "start over" that renames the
  unreadable vault instead of deleting it.
- **Atomic saves** — temp file + rename, plus a `.bak` of the last good vault, because a corrupted
  account file is a terrible experience.
- **Secret redaction in logs** — cookies, passwords, and auth tickets are scrubbed by pattern.

### Everyday features

- Groups (create, rename, delete, recolor), tags, aliases, notes, pins, drag-to-reorder.
- Search across aliases, usernames, tags, notes, and group names.
- Recent games and favorites; game search powered by Roblox omni-search.
- Server browser: player counts, ping, copy Job ID, join-smallest, join a specific server.
- Cookie rotation (signs out other sessions and stores the new cookie).
- Activity log (launch, rotation, import, lock events — never secrets).
- Encrypted backup export/import; plaintext export only behind an explicit confirmation.
- Saved passwords can be copied individually (confirmation + clipboard clear) or wiped in bulk from
  Settings → Security.
- Dark/light/system theme, accent colors, compact mode.
- Command palette (`Ctrl K`), add (`Ctrl N`), settings (`Ctrl ,`), lock (`Ctrl L`).
- Optional Developer Mode enables copying `rbx-player` launch links — with warnings, because those
  links are equivalent to handing over the account.

### Deliberately not included

These classic features are intentionally absent for now. They either require injecting into the
Roblox client, modify the Roblox installation, or create a large attack surface for account theft:

- In-game account control (`Nexus.lua` / WebSocket command bridge).
- FPS unlocker / `ClientAppSettings.json` patching.
- Cookie-based password/email changes from inside the manager.
- Quick Login code generation.
- Group joining, outfit viewer, player finder, server-region lookup.

The roadmap is in [docs/ROADMAP.md](docs/ROADMAP.md). The priority is safe account switching, not
in-game automation.

---

## How account separation actually works

This is the part that matters, and it is the same mechanism the classic manager uses. AltDeck just
implements it with strict isolation and no secret leakage to the UI.

```
┌──────────────┐   cookie    ┌──────────────────────┐  auth ticket   ┌────────────────────┐
│ Encrypted    │ ──────────► │ RobloxSession        │ ─────────────► │ roblox-player: URI │
│ vault        │             │ (one per account)    │                │ + BrowserTrackerID │
└──────────────┘             └──────────────────────┘                └─────────┬──────────┘
                                                                               │
                                                                     ┌─────────▼──────────┐
                                                                     │ RobloxPlayerBeta   │
                                                                     │ account A (PID)    │
                                                                     └────────────────────┘
```

1. **Cookie is the login.** Roblox identifies a web session with the `.ROBLOSECURITY` cookie.
   AltDeck stores one per account and creates a fresh `RobloxSession` for it. Sessions never share
   a jar.
2. **Validate.** `GET https://users.roblox.com/v1/users/authenticated` with the cookie returns the
   user ID and username, or `401` if the session is dead.
3. **Get a CSRF token.** `POST https://auth.roblox.com/v1/authentication-ticket/` intentionally
   fails with `403` and an `x-csrf-token` header. That token is cached for a few minutes.
4. **Get an authentication ticket.** Retry the same endpoint with `X-CSRF-TOKEN`, a game-page
   `Referer`, and `Origin`. Roblox returns the short-lived ticket in the
   `rbx-authentication-ticket` response header.
5. **Launch the client.** The ticket is placed in a `roblox-player:` URI together with a
   `PlaceLauncher.ashx` URL, a launch timestamp, and the account's `browsertrackerid`. Windows hands
   the URI to the installed Roblox Player, which starts its own client for that account. The cookie
   is never injected into an already-running process.
6. **Identify the instance.** The client is started with `-b <BrowserTrackerID>`. AltDeck scans
   `RobloxPlayerBeta.exe` command lines and maps PID → account, so "close this client" only closes
   the right one.
7. **Allow more clients.** Roblox guards against a second client with the named mutex
   `ROBLOX_singletonEvent`. AltDeck starts a hidden PowerShell process that opens that handle and
   holds it for the app's lifetime. Subsequent clients see the singleton object already exists and
   start normally. No DLL injection, no memory writes, no patching.
8. **Rotate when idle.** `POST /authentication/signoutfromallsessionsandreauthenticate` invalidates
   other sessions and returns a new `.ROBLOSECURITY`, which replaces the stored one. This keeps
   rarely used accounts from silently expiring.

Private servers use `RequestPrivateGame` with the invitation's `linkCode` and the account's
`accessCode`. Both legacy `?privateServerLinkCode=...` links and current
`/share?code=…&type=Server` invites are accepted with no manual Place ID: the share code is resolved
through `POST /sharelinks/v1/resolve-link` with a working account, the universe's root place is
looked up, and the access code comes from
`GET /v1/games/{placeId}/private-servers?linkCode=…` (with the game page as a fallback). Follow-user
launches are supported by the launcher API, though not exposed in the current UI.

If a launch link appears to do nothing, check `logs/app.log`: every hand-off records which method
Windows accepted. AltDeck reads `HKCR\roblox-player\shell\open\command` (plus the `HKCU`/`HKLM`
copies) and, when the normal shell hand-off is refused, starts that launcher directly before falling
back to `rundll32 url.dll,FileProtocolHandler`. A registration pointing at a deleted file is skipped,
so reinstall Roblox — or run your bootstrapper once — to re-register the protocol.

### Account browser

"Open browser" creates a separate `BrowserWindow` for one account:

- a dedicated in-memory session partition (`altdeck-browser-<account id>`),
- `.ROBLOSECURITY` seeded with `session.cookies.set` before the page loads,
- a desktop Chrome user agent (Roblox renders a degraded page for the default Electron one),
- no preload, no Node, permissions denied, downloads denied,
- top-level navigation allowed inside `https://*.roblox.com`; other links open in the system browser,
- Play / Join inside the window hands the page's `roblox-player:` link to Windows, so the game starts
  in the account the window is signed in as (the stock Player, Bloxstrap, and Fishstrap all work),
- the partition is cleared and discarded when the window closes or the vault locks,
- if Roblox rotates the cookie during the browsing session, the vault copy is updated, and reopening
  a window with a rotated cookie re-seeds it and reloads the page.

The cookie never enters the renderer; the window is just a normal, isolated browser.

### Adding an account through the sign-in window

This mirrors the classic account manager: you type into a real Roblox page instead of finding a
cookie by hand.

1. **Add account → Sign in with Roblox.**
2. AltDeck creates a fresh in-memory session partition and opens a plain `BrowserWindow` at
   `https://www.roblox.com/login`. It has a minimal preload that only removes the WebAuthn surface,
   no application code, and no relation to your normal browser.
3. You sign in normally. Passwords, passkeys, 2FA, and captchas all happen in Roblox's own page.
   Passkey prompts are suppressed in this window (WebAuthn is disabled only for it) so the password
   form is used — this is what makes password capture possible. Your normal browser is unaffected.
4. The main process polls that partition for `.ROBLOSECURITY`. As soon as Roblox sets it, the window
   closes itself and the partition is cleared and discarded.
5. The cookie is validated against `users.roblox.com`. If the account already exists, its session is
   refreshed instead of creating a duplicate.
6. If **Save the password in the vault** is enabled, the password is read from the sign-in request
   body (`auth.roblox.com/*login*`) and encrypted alongside the cookie. Turn it off to keep only the
   session cookie.

The password is never sent to React, never logged, and never leaves the main process. On a passkey
or SSO sign-in there may be no password to capture; the account is still added with its cookie.

---

## Security model

Full details, threat model, and known gaps: [SECURITY.md](SECURITY.md).

**At rest**

- Vault: `vault.altdeck` — scrypt → AES-256-GCM, random 128-bit salt, 96-bit IV, 128-bit tag.
  Header parameters are authenticated; a downgrade breaks decryption.
- Device key: `device.key` — the vault key encrypted by Windows DPAPI via Electron `safeStorage`.
  It is bound to the current Windows user; copying it to another machine does nothing.
- Settings and logs contain no cookies or passwords.

**In the app**

- The renderer is sandboxed (`sandbox: true`), context-isolated, has no Node integration, and is
  loaded from local files only.
- A strict CSP is set both as a meta tag and via response headers. External navigation and popups
  are denied; only `https://*.roblox.com` links can be opened in the system browser.
- The preload bridge is a fixed allowlist of IPC calls. Account objects sent to React contain no
  cookie or password — only `hasPassword`.
- Sign-in uses a separate `BrowserWindow` with its own in-memory session partition. It has no Node
  access and no application code; its only preload removes the WebAuthn surface so Roblox uses the
  password form. The partition is cleared and discarded when the window closes.
- Passwords are captured only from the `auth.roblox.com/v2/login` request body inside that window,
  only when password saving is enabled; they are stored in the encrypted vault, never sent to React.
- Cookies are decrypted only in the main process, only when launching or when the user explicitly
  confirms "Copy cookie". The clipboard is cleared after 60 seconds if unchanged.
- No telemetry, no auto-updater, no remote content, no analytics.

**Local API**

- Off by default, binds `127.0.0.1` only, requires `Authorization: Bearer <token>`.
- The token lives inside the encrypted vault and can be regenerated.
- `/v1/launch` is a separate opt-in.
- Works only while the vault is unlocked.

**What it does not protect against**

- Malware, keyloggers, or an attacker with your Windows session (device unlock is exactly that).
- Screen recording, clipboard snooping before the 60-second clear, or a compromised Roblox client.
- A saved password is a second credential. If the vault is open on an unattended machine, it is
  exposed exactly like the cookie. Disable password saving if you do not want that trade-off.
- Roblox-side bans or rate limits. Alt accounts are fine by the platform, but individual games may
  prohibit them.
- Anyone you give an `rbx-player` link or a cookie to. Those are the account.

---

## Install and run

### From the release package

1. Verify the installer against `SHA256SUMS.txt`:

   ```powershell
   Get-FileHash .\AltDeck-1.0.2-x64.exe -Algorithm SHA256
   ```

   In the source tree the same file is under `release\`.

2. Run `AltDeck-1.0.2-x64.exe`. It is a per-user NSIS installer and lets you choose the install
   directory. The build is **unsigned**, so Windows SmartScreen may warn.
3. Create a vault password on first launch. No Node.js is needed.

### From source

Requirements: Windows 10/11, Node.js 22+, and the Roblox Player installed (for launching).

```powershell
cd <altdeck-folder>
npm install
npm run dev        # development app with HMR
npm run build      # production bundles in out/
npm run start      # preview the production bundles
npm run dist       # Windows NSIS installer in release/
```

If `npm install` skips Electron's postinstall (some environments disable scripts), run:

```powershell
node node_modules\electron\install.js
```

### Source distribution

`npm run package:source` writes `release/AltDeck-<version>-source.zip`, a complete source tree with
no `node_modules`, `out`, or release artifacts, plus `release/SHA256SUMS.txt`. The zip includes this
README and `BUILDING.md`.

`npm run package:release` rebuilds the installer and then the source zip.

### Portable / test data directory

Set `ALTDECK_USER_DATA` to keep the vault, settings, and logs in a custom folder:

```powershell
$env:ALTDECK_USER_DATA = "D:\AltDeck-Portable"
npm run start
```

This is also what the automated tests use to avoid touching your real vault.

### Where data lives

Default: `%APPDATA%\AltDeck\`

| File | Contents |
| --- | --- |
| `vault.altdeck` | Encrypted accounts, groups, local-API token |
| `vault.altdeck.bak` | Previous good vault |
| `vault.altdeck.old-*` | Vaults preserved by "start over" |
| `device.key` | DPAPI-wrapped vault key (only if device unlock is on) |
| `settings.json` | Theme, launcher options, recent games — no secrets |
| `logs/app.log` | Redacted application log |
| `logs/activity.jsonl` | Redacted activity timeline |
| `runtime/singleton.ps1` | Helper script that holds the multi-instance mutex |

Back up `vault.altdeck` (and remember the password) or use **Settings → Security → Export
encrypted**. A plaintext export is available but deliberately scary; it includes cookies and any
saved passwords in readable form.

---

## Migrating from ic3w0lf22’s RAM

RAM stores its cookies in its own encrypted account file, so there is no browser-console snippet that
can read them (`.ROBLOSECURITY` is also `HttpOnly`). Use RAM’s own local API instead — it is the
privileged equivalent of DevTools → Application → Cookies.

**In RAM**

1. Open **Settings → Developer**, enable **Developer Mode**, and enable the **Web Server**.
2. Set a web-server password of **at least 6 characters** (the API rejects shorter ones).
3. Enable **Allow Get Accounts** and **Allow Get Cookie**.
4. Note the port (default `7963`).

If the UI does not expose those switches, close RAM and set them in `RAMSettings.ini` next to the
RAM executable, then restart it:

```ini
[Developer]
EnableWebServer=true

[WebServer]
WebServerPort=7963
Password=your-6-plus-character-password
AllowGetAccounts=true
AllowGetCookie=true
```

**Export the cookies**

```powershell
powershell -ExecutionPolicy Bypass -File ".\tools\ram-export.ps1"
```

Run that from the AltDeck source folder. It prompts for the RAM web-server password and writes one
cookie per line to `%USERPROFILE%\Desktop\ram-cookies.txt`. Then in AltDeck:

**Add account → Paste cookie → Load .txt** (or drag the file onto AltDeck).

If an account is skipped, its RAM cookie has expired — sign in to it in RAM again and rerun the
script. Delete `ram-cookies.txt` and clear the clipboard after importing.

## Local automation API

Enable in **Settings → Automation**, then:

```powershell
$token = "<token from settings>"

curl http://127.0.0.1:7953/v1/health
curl http://127.0.0.1:7953/v1/accounts -H "Authorization: Bearer $token"
curl http://127.0.0.1:7953/v1/status   -H "Authorization: Bearer $token"

curl -X POST http://127.0.0.1:7953/v1/launch `
  -H "Authorization: Bearer $token" `
  -H "Content-Type: application/json" `
  -d '{"accounts":["@Main"],"placeId":"920587237"}'
```

`/v1/launch` returns `403` unless **Allow /v1/launch** is enabled. Account objects in API responses
never include cookies.

---

## Development

```powershell
npm run typecheck   # strict TS for main, preload, and renderer
npm run test:parser # unit test for the Roblox login-body parser
npm run test:browser # account browser: cookie seeding, session clearing, lock-closes-window
npm run smoke       # Electron + Playwright: sign-in window, vault, settings, lock/unlock, reload
npm run visual      # seeded fixture → screenshots for the docs
npm run icon        # regenerate build/icon.png (pure Node PNG writer)
```

The smoke test exercises the real app end to end: vault creation, bulk-cookie parsing, password
change (re-encryption), DPAPI device unlock, the local API's auth boundary, multi-instance helper
startup, lock/unlock, and persistence across a renderer reload.

Project layout:

```
src/main/          trusted process: vault, crypto, Roblox sessions, launcher, local API
src/preload/       narrow contextBridge surface
src/renderer/      React UI (never sees secrets)
src/shared/        IPC types and Roblox constants
scripts/           smoke test, visual fixture, icon generator
docs/              roadmap and architecture notes
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for module-level details and design trade-offs.

---

## Credits

- Mechanics and feature inspiration: **ic3w0lf22/Roblox-Account-Manager** (GPL-3.0). AltDeck is an
  independent implementation and contains no code from that project.
- Roblox endpoints are undocumented and can change without notice.

## License

MIT — see [LICENSE](LICENSE). Use at your own risk. Multi-instance support may be considered a
grey area by Roblox; some games disallow alternate accounts. You are responsible for how you use
this tool and for the safety of your accounts.
