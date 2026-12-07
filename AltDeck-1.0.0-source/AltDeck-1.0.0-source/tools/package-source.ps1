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

# Build instructions belong next to the installer too.
Copy-Item -LiteralPath (Join-Path $root 'BUILDING.md') -Destination (Join-Path $OutputDirectory 'BUILDING.md') -Force

$readmeTemplate = Join-Path $root 'tools\release-README.md'
if (Test-Path -LiteralPath $readmeTemplate) {
  $readme = (Get-Content -LiteralPath $readmeTemplate -Raw).Replace('__VERSION__', $version)
  $utf8NoBom = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText((Join-Path $OutputDirectory 'README.md'), $readme, $utf8NoBom)
}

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
