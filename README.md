# AltDeck 1.0.0

A secure, modern Roblox account manager for Windows.

## What's in this folder

| File | Purpose |
| --- | --- |
| `AltDeck-1.0.0-x64.exe` | Windows installer (NSIS, per-user, unsigned) |
| `AltDeck-1.0.0-source.zip` | Complete MIT source, ready to build |
| `BUILDING.md` | Build and test instructions |
| `SHA256SUMS.txt` | SHA-256 hashes for the installer and source zip |

## Install

1. Check the hashes first:

   ```powershell
   Get-FileHash .\AltDeck-1.0.0-x64.exe -Algorithm SHA256
   Get-FileHash .\AltDeck-1.0.0-source.zip -Algorithm SHA256
   ```

   Compare them with `SHA256SUMS.txt`.

2. Run `AltDeck-1.0.0-x64.exe`.
   This build is **not code signed**, so Windows SmartScreen may warn. You can build it yourself
   from the source zip if you prefer.

3. Create a vault password on first launch. Account cookies and any saved passwords are encrypted
   locally under `%APPDATA%\AltDeck`.

## Build from source

```powershell
Expand-Archive .\AltDeck-1.0.0-source.zip
cd .\AltDeck-1.0.0-source
npm ci
npm run dev
# or
npm run dist
```

See `BUILDING.md` for requirements, tests, and packaging.

## Safety

- A `.ROBLOSECURITY` cookie or saved password is the account. Never share either.
- The installer and source zip are unsigned; verify the hashes.
- AltDeck is not affiliated with Roblox Corporation. Use at your own risk; some games disallow
  alternate accounts.

## License

MIT. See `LICENSE` inside the source zip.
