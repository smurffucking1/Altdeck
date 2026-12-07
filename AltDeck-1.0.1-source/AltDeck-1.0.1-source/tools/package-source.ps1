[CmdletBinding()]
param(
  [string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$package = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$version = $package.version

if (-not $OutputDirectory) {
  $OutputDirectory = Join-Path $root 'release'
}
New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null

$stageParent = Join-Path $env:TEMP ("altdeck-source-" + [Guid]::NewGuid().ToString('N'))
$stage = Join-Path $stageParent "AltDeck-$version-source"
New-Item -ItemType Directory -Path $stage -Force | Out-Null

$items = @(
  'src',
  'scripts',
  'tools',
  'docs',
  'screenshots',
  'build',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'tsconfig.node.json',
  'tsconfig.web.json',
  'electron.vite.config.ts',
  'electron-builder.yml',
  'README.md',
  'BUILDING.md',
  'SECURITY.md',
  'LICENSE',
  '.gitignore',
  'grab-cookie.cmd'
)

foreach ($item in $items) {
  $source = Join-Path $root $item
  if (-not (Test-Path -LiteralPath $source)) {
    Write-Warning "Skipping missing item: $item"
    continue
  }
  Copy-Item -LiteralPath $source -Destination $stage -Recurse -Force
}

$zipPath = Join-Path $OutputDirectory "AltDeck-$version-source.zip"
if (Test-Path -LiteralPath $zipPath) {
  Remove-Item -LiteralPath $zipPath -Force
}

Write-Host "Creating $zipPath ..."
Compress-Archive -Path $stage -DestinationPath $zipPath -CompressionLevel Optimal -Force

# Keep the release folder self-contained: same README, screenshots, docs, and RAM exporter.
Copy-Item -LiteralPath (Join-Path $root 'README.md') -Destination (Join-Path $OutputDirectory 'README.md') -Force
Copy-Item -LiteralPath (Join-Path $root 'BUILDING.md') -Destination (Join-Path $OutputDirectory 'BUILDING.md') -Force
Copy-Item -LiteralPath (Join-Path $root 'SECURITY.md') -Destination (Join-Path $OutputDirectory 'SECURITY.md') -Force
Copy-Item -LiteralPath (Join-Path $root 'LICENSE') -Destination (Join-Path $OutputDirectory 'LICENSE') -Force

$releaseDocs = Join-Path $OutputDirectory 'docs'
if (Test-Path -LiteralPath $releaseDocs) {
  Remove-Item -LiteralPath $releaseDocs -Recurse -Force
}
Copy-Item -LiteralPath (Join-Path $root 'docs') -Destination $OutputDirectory -Recurse -Force

$releaseScreenshots = Join-Path $OutputDirectory 'screenshots'
if (Test-Path -LiteralPath $releaseScreenshots) {
  Remove-Item -LiteralPath $releaseScreenshots -Recurse -Force
}
Copy-Item -LiteralPath (Join-Path $root 'screenshots') -Destination $OutputDirectory -Recurse -Force

$releaseTools = Join-Path $OutputDirectory 'tools'
New-Item -ItemType Directory -Path $releaseTools -Force | Out-Null
Copy-Item -LiteralPath (Join-Path $root 'tools\ram-export.ps1') -Destination $releaseTools -Force

$checksums = [System.Collections.Generic.List[string]]::new()
foreach ($artifact in @(
  (Join-Path $OutputDirectory "AltDeck-$version-x64.exe"),
  $zipPath
)) {
  if (Test-Path -LiteralPath $artifact) {
    $hash = (Get-FileHash -LiteralPath $artifact -Algorithm SHA256).Hash.ToLowerInvariant()
    $checksums.Add("$hash  $(Split-Path -Leaf $artifact)")
  }
}

if ($checksums.Count -gt 0) {
  Set-Content -LiteralPath (Join-Path $OutputDirectory 'SHA256SUMS.txt') -Value $checksums -Encoding ascii
}

Remove-Item -LiteralPath $stageParent -Recurse -Force

Write-Host ''
Write-Host "Source package: $zipPath"
Write-Host "Instructions:   $(Join-Path $OutputDirectory 'BUILDING.md')"
if ($checksums.Count -gt 0) {
  Write-Host "Checksums:      $(Join-Path $OutputDirectory 'SHA256SUMS.txt')"
}
