# Architecture

AltDeck is an Electron application with three trust zones:

```
┌────────────────────────────── main process (trusted) ──────────────────────────────┐
│  Vault  ── crypto (scrypt/AES-GCM) ── safeStorage (DPAPI)                          │
│  AccountsService ── RobloxSession(s) ── http helpers ── avatar/game/server APIs      │
│  Launcher ── auth ticket ── roblox-player URI ── process tracker ── MutexHolder     │
│  LocalApi (loopback, token)        Settings        Logger/activity (redacted)      │
└─────────────────────────────────────┬───────────────────────────────────────────────┘
                                      │ narrow, typed IPC allowlist
┌─────────────────────────────────────▼───────────────────────────────────────────────┐
│ preload: contextBridge → window.altdeck (no fs, no child_process, no secrets)        │
└─────────────────────────────────────┬───────────────────────────────────────────────┘
┌─────────────────────────────────────▼───────────────────────────────────────────────┐
│ renderer: React + Zustand, sandboxed, CSP, local files only                          │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

## Main modules

| Module | Responsibility |
| --- | --- |
| `src/main/index.ts` | Lifecycle, window hardening, CSP, auto-lock, cookie-refresh scheduler, wiring |
| `src/main/crypto.ts` | KDF, envelope encryption/decryption, parameter validation, AAD |
| `src/main/store/vault.ts` | Vault document, atomic persistence, device key, backup/import, lock |
| `src/main/store/settings.ts` | Non-secret preferences with schema coercion |
| `src/main/roblox/http.ts` | Per-account HTTP session, CSRF, auth ticket, cookie rotation |
| `src/main/roblox/accounts.ts` | Account CRUD, validation, projections for the UI |
| `src/main/roblox/loginBrowser.ts` | Isolated Roblox sign-in window, cookie + optional password capture |
| `src/main/roblox/launcher.ts` | Target parsing, launch URI, auto-close, kill, dev join links |
| `src/main/roblox/playerProtocol.ts` | `roblox-player:` link hand-off: registry lookup, shell → direct handler → `rundll32` fallbacks |
| `src/main/roblox/mutex.ts` | Hidden PowerShell holder for Roblox's singleton objects |
| `src/main/roblox/processes.ts` | `RobloxPlayerBeta.exe` scan, PID ↔ BrowserTrackerID mapping |
| `src/main/roblox/servers.ts` | Public server list, join-smallest, game search/info, icons |
| `src/main/api/localApi.ts` | Opt-in loopback HTTP API with bearer auth |
| `src/main/ipc.ts` | Channel allowlist, argument checks, event broadcasts |

## Data model

```ts
VaultDoc {
  version: 1
  accounts: AccountRecord[]   // cookie + optional password live here only
  groups: GroupRecord[]
  meta: { apiToken, createdAt, updatedAt }
}

AccountRecord {
  id, userId, username, displayName, alias, description,
  groupId, tags[], pinned, order,
  createdAt, lastUsedAt, lastValidatedAt, lastRefreshAt,
  status: valid | expired | unknown | refreshing,
  avatarUrl, cookie, password, passwordUpdatedAt, browserTrackerId
}
```

`AccountView` is the renderer projection and deliberately omits `cookie`, `password`, and
`browserTrackerId`. It exposes `hasPassword` and `passwordUpdatedAt` for the Passwords tab.

## Launch sequence

```
renderer: launch({accountIds, placeId, jobId, vip})
  main:   ensure protocol registered
          ensure multi-instance helper (if enabled)
          for each account (staggered):
            optional: close previous PID for this BrowserTrackerID
            RobloxSession#authenticationTicket()
              → CSRF token dance (403 → x-csrf-token → retry)
              → rbx-authentication-ticket header
            optional: resolve VIP accessCode
            optional: pick random public server
            build roblox-player:1+launchmode:play+gameinfo:<ticket>+...
            openPlayerProtocol(uri)   // shell → registered handler → rundll32
            mark lastUsedAt
  OS:     Roblox Player handles the URI and starts a client
  main:   process tracker maps -b <tracker> → PID
```

No ticket or cookie is returned to the renderer.

## Design trade-offs

**Whole-vault encryption vs per-field.** Encrypting the entire document is simpler to reason about
and leaks no metadata (usernames, counts, groups). The cost is that any save rewrites the whole
vault; at realistic alt-account counts this is negligible.

**Electron vs native.** Electron gives a modern UI, fast iteration, and a well-understood sandbox
model. It costs memory. The security boundary is meaningful only if the renderer never receives
secrets, which is why account projections are computed in main.

**PowerShell mutex holder vs native addon.** A native addon would avoid a child process, but adds
build tooling and binary compatibility risk. The PowerShell helper is small, auditable, requires no
elevation, and can be replaced later without touching the rest of the launcher.

**No auto-updater.** Auto-update is a remote-code path and a supply-chain risk. The trade-off is
manual updates. If you add one, sign releases and verify signatures before applying.

**Cookie copy remains.** Some users genuinely need to move a session to another tool. It stays,
but behind a confirmation, a danger-styled dialog, and a clipboard auto-clear. It is not part of the
normal launch path.
