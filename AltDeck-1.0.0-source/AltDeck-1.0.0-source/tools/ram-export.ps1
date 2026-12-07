param(
  [string]$Port = '7963',
  [string]$Password,
  [string]$OutFile = (Join-Path ([Environment]::GetFolderPath('Desktop')) 'ram-cookies.txt')
)

$ErrorActionPreference = 'Stop'
$base = "http://localhost:$Port"

if (-not $Password) {
  $secure = Read-Host 'RAM web server password' -AsSecureString
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try {
    $Password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  }
}

$encodedPassword = [Uri]::EscapeDataString($Password)

Write-Host "Querying RAM at $base ..."
try {
  $namesRaw = (Invoke-WebRequest -UseBasicParsing "$base/GetAccounts?Password=$encodedPassword").Content
} catch {
  throw @"
GetAccounts failed: $($_.Exception.Message)

In RAM:
  Settings -> Developer -> enable Developer Mode
  enable the Web Server
  set a password of 6+ characters (required by the API)
  enable Allow Get Accounts and Allow Get Cookie
  make sure the port is $Port

If the UI does not expose them, edit RAMSettings.ini next to the RAM
executable, then restart RAM:
  [Developer]
  EnableWebServer=true
  [WebServer]
  WebServerPort=$Port
  Password=your-6-plus-character-password
  AllowGetAccounts=true
  AllowGetCookie=true
"@
}

$names = @(
  $namesRaw -split ',' |
    ForEach-Object { $_.Trim() } |
    Where-Object { $_ }
)

if ($names.Count -eq 0) {
  throw 'RAM returned no accounts.'
}

$cookies = [System.Collections.Generic.List[string]]::new()
$failed = [System.Collections.Generic.List[string]]::new()

foreach ($name in $names) {
  $encodedName = [Uri]::EscapeDataString($name)
  try {
    $cookie = (Invoke-WebRequest -UseBasicParsing "$base/GetCookie?Account=$encodedName&Password=$encodedPassword").Content.Trim()
    if ($cookie.Length -gt 80 -and $cookie -notmatch '^Invalid') {
      $cookies.Add($cookie)
      Write-Host ("  ok   {0}" -f $name)
    } else {
      $failed.Add("$name (expired or not returned)")
      Write-Host ("  skip {0}" -f $name)
    }
  } catch {
    $failed.Add("$name ($($_.Exception.Message))")
    Write-Host ("  skip {0}" -f $name)
  }
}

if ($cookies.Count -eq 0) {
  throw 'No cookies were exported. Re-login any expired accounts in RAM and try again.'
}

$policy = [System.IO.File]::Open($OutFile, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
try {
  $writer = [System.IO.StreamWriter]::new($policy, [System.Text.Encoding]::ASCII)
  try {
    foreach ($cookie in $cookies) { $writer.WriteLine($cookie) }
  } finally {
    $writer.Dispose()
  }
} finally {
  $policy.Dispose()
}

Write-Host ''
Write-Host ("Saved {0} cookies to {1}" -f $cookies.Count, $OutFile)
if ($failed.Count -gt 0) {
  Write-Warning ("Skipped {0}: {1}" -f $failed.Count, ($failed -join '; '))
}
Write-Host ''
Write-Host 'AltDeck -> Add account -> Paste cookie -> Load .txt'
Write-Host 'Delete the file and clear your clipboard after importing.'
