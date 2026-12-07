# Roadmap

AltDeck focuses on safe account switching. Features that require injecting into or modifying the
Roblox client are out of scope unless they can be implemented without weakening that boundary.

## Next

- **Presence** — online / in-game state via the Presence API, with a clear rate-limit budget.
- **Account utilities** — email and password changes through the official web endpoints, behind a
  PIN-aware confirmation flow.
- **Quick Login handoff** — open Roblox's cross-device login flow without generating or storing
  one-time codes in the app.
- **Per-account launch presets** — save a Place ID + Job ID per account, with one-click rejoin.
- **Sortable columns** — last used, name, group, status.
- **Vault rekey without password change** — rotate KDF salt/parameters on demand.

## Later

- **Signed auto-update** — optional, signature-verified, opt-in only.
- **macOS/Linux** — blocked by the Roblox Player's availability, not by Electron.
- **Plugin API** — stable local API scopes per integration (read-only / launch / rotate).
- **Encrypted cloud sync** — user-provided WebDAV/S3, client-side encryption only, no server.

## Explicitly out of scope

- In-game control bridges (`Nexus.lua`, WebSockets into the client).
- FPS unlockers and client-file patching.
- Any flow that asks a user to paste a cookie into a remote service.
- Bulk account creation, captcha solving, or automation that violates Roblox's terms.

## Quality work

- Property-based tests for the vault envelope and KDF validation.
- Fuzz the import path (malformed vaults, oversized records).
- More endpoint tests with recorded fixtures so CI does not depend on live Roblox APIs.
- Code signing and reproducible release builds.
