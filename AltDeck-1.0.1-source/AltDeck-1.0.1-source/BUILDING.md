# Building AltDeck from source

AltDeck is an Electron + React + TypeScript app. The Roblox client features are Windows-only.

## Requirements

- Windows 10/11 (x64)
- Node.js 22 or newer
- npm (bundled with Node)
- Roblox Player installed (only needed to launch/join games)
- PowerShell 5.1+ (already on Windows)

## Get running

```powershell
cd <path-to-altdeck>
npm ci
```

If Electron's postinstall was skipped by your environment and `node_modules\electron\dist` is
missing:

```powershell
node node_modules\electron\install.js
```

Start the development app:

```powershell
npm run dev
```

## Build the installer

```powershell
npm run build        # bundles main, preload, renderer into out/
npm run start        # preview the production bundles
npm run dist         # NSIS installer -> release/AltDeck-<version>-x64.exe
```

The Windows installer is per-user, lets the user choose the install directory, and is **not code
signed** in this repository. Windows SmartScreen may warn. Build from source if you prefer.

## Package the source distribution

```powershell
npm run package:source
```

This creates:

```text
release/AltDeck-<version>-source.zip   full source, no node_modules/out/release
release/SHA256SUMS.txt                 hashes for the installer and source zip
```

The zip contains a top-level `AltDeck-<version>-source/` folder, so extracting it does not scatter
files. It includes the README, this build guide, screenshots, scripts, tools, and the app icon.

To rebuild both artifacts:

```powershell
npm run package:release
```

## Tests

```powershell
npm run typecheck     # strict TypeScript for main, preload, renderer
npm run test:parser   # login-body parser unit tests
npm run smoke         # Electron + Playwright: vault, sign-in window, lock/unlock, local API, reload
npm run test:browser  # account browser: cookie seeding, session clearing, lock-closes-window
npm run visual        # seeded fixture -> screenshots in screenshots/
```

`smoke`, `test:browser`, and `visual` launch Electron. They use isolated data folders
(`.smoke-data/`, `.browser-test-data/`, `.visual-data/`) so they never touch your real vault.

## Portable / custom data directory

```powershell
$env:ALTDECK_USER_DATA = "D:\AltDeck-Portable"
npm run start
```

All vault/settings/log files go under that folder.

## Project layout

```text
src/main/          trusted process: vault, crypto, Roblox sessions, launcher, browsers, local API
src/preload/       narrow IPC bridge + the sign-in window WebAuthn suppressor
src/renderer/      React UI (never receives cookies or passwords)
src/shared/        IPC types and Roblox constants
scripts/           smoke/visual tests, fixture, icon generator, source packaging helpers
tools/             cookie grabber, RAM password exporter, release packaging
docs/              architecture and roadmap
screenshots/       README images
build/             application icon
```

## Release checklist

1. `npm run typecheck`
2. `npm run test:parser`
3. `npm run smoke`
4. `npm run test:browser`
5. `npm run visual`
6. `npm run dist`
7. `npm run package:source`
8. Verify `release/SHA256SUMS.txt` against the files.

## Security notes

- Never commit or publish `vault.altdeck`, `device.key`, `settings.json`, or anything from
  `%APPDATA%\AltDeck`.
- The test fixtures contain fake cookies/passwords only.
- The app is intentionally Windows-only because Roblox Player is.
- License: MIT. Roblox is a trademark of Roblox Corporation; AltDeck is not affiliated.
