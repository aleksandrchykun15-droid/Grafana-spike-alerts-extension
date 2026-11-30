# Grafana Site Watch - updater.
# Checks GitHub for a newer version and copies it into the extension folder. The extension notices
# the newer manifest.json on disk and reloads itself (see background.js).
# Used by the "Update" button in the extension (through native-host.ps1), by the optional hourly
# scheduled task, and by hand. Works in Windows PowerShell 5.1 and PowerShell 7.
#
#   update.ps1              update if GitHub has a newer version
#   update.ps1 -CheckOnly   only report the versions
#   -Json                   print one JSON line: {status, local, remote, message}
#                           status: up-to-date | available | updated | git | error

param(
  [string]$InstallDir = (Split-Path -Parent $PSScriptRoot),
  [switch]$CheckOnly,
  [switch]$Force,
  [switch]$Json
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Repo = 'aleksandrchykun15-droid/Grafana-spike-alerts-extension'
$Branch = 'main'

$logDir = Join-Path $env:LOCALAPPDATA 'GrafanaSiteWatch'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'update.log'
if ((Test-Path $log) -and (Get-Item $log).Length -gt 200KB) { Get-Content $log -Tail 200 | Set-Content $log -Encoding UTF8 }

function Write-Log([string]$m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content -Path $log -Encoding UTF8 }
function Finish([string]$status, $local, $remote, [string]$message, [int]$code = 0) {
  if (-not $CheckOnly -or $status -eq 'error') { Write-Log "$status $local -> $remote $message" }
  $o = [ordered]@{ status = $status; local = "$local"; remote = "$remote"; message = $message }
  if ($Json) { Write-Output ($o | ConvertTo-Json -Compress) }
  else { Write-Output ("{0}: local {1}, GitHub {2} {3}" -f $status, $local, $remote, $message) }
  exit $code
}

$local = $null; $remote = $null
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $manifestPath = Join-Path $InstallDir 'manifest.json'
  if (-not (Test-Path $manifestPath)) { throw "manifest.json not found in $InstallDir" }
  $local = [version](Get-Content $manifestPath -Raw | ConvertFrom-Json).version

  $stamp = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  $raw = Invoke-WebRequest -UseBasicParsing -Uri "https://raw.githubusercontent.com/$Repo/$Branch/manifest.json?t=$stamp"
  $remote = [version]($raw.Content | ConvertFrom-Json).version

  $newer = $Force -or $remote -gt $local
  if (-not $newer) { Finish 'up-to-date' $local $remote '' }
  if ($CheckOnly) { Finish 'available' $local $remote '' }
  if (Test-Path (Join-Path $InstallDir '.git')) { Finish 'git' $local $remote "$InstallDir is a git working copy: use git pull there" }

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("gsw-update-" + [guid]::NewGuid())
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    $zip = Join-Path $tmp 'src.zip'
    Invoke-WebRequest -UseBasicParsing -Uri "https://codeload.github.com/$Repo/zip/refs/heads/$Branch" -OutFile $zip
    # .NET directly: Expand-Archive breaks when a PowerShell 7 module path leaks into 5.1.
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, (Join-Path $tmp 'src'))
    $tmp2 = Join-Path $tmp 'src'
    $src = Get-ChildItem -Path $tmp2 -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'manifest.json') } | Select-Object -First 1
    if (-not $src) { throw 'manifest.json not found in the downloaded archive' }
    $srcVer = [version](Get-Content (Join-Path $src.FullName 'manifest.json') -Raw | ConvertFrom-Json).version

    # Everything except manifest.json first, manifest.json last: the extension reloads when it sees
    # the new version, so all other files must already be in place by then.
    $srcManifest = Join-Path $src.FullName 'manifest.json'
    Get-ChildItem -Path $src.FullName -Recurse -File | Where-Object { $_.FullName -ne $srcManifest } | ForEach-Object {
      $rel = $_.FullName.Substring($src.FullName.Length).TrimStart('\', '/')
      $dst = Join-Path $InstallDir $rel
      New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dst) | Out-Null
      Copy-Item -LiteralPath $_.FullName -Destination $dst -Force
    }
    Copy-Item -LiteralPath $srcManifest -Destination $manifestPath -Force
  } finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
  Finish 'updated' $local $srcVer ''
} catch {
  Finish 'error' $local $remote $_.Exception.Message 1
}
