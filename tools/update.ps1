# Grafana Site Watch - updater.
# Checks GitHub for a newer version and copies it into the extension folder. The extension notices
# the newer manifest.json on disk and reloads itself within a minute (see background.js).
# Run by the scheduled task that install-updater.ps1 creates; safe to run by hand too.
# Works in Windows PowerShell 5.1 and PowerShell 7.

param(
  [string]$InstallDir = (Split-Path -Parent $PSScriptRoot),
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$Repo = 'aleksandrchykun15-droid/Grafana-spike-alerts-extension'
$Branch = 'main'

$logDir = Join-Path $env:LOCALAPPDATA 'GrafanaSiteWatch'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'update.log'
function Write-Log([string]$m) {
  "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Add-Content -Path $log -Encoding UTF8
  Write-Output $m
}
# keep the log small
if ((Test-Path $log) -and (Get-Item $log).Length -gt 200KB) { Get-Content $log -Tail 200 | Set-Content $log -Encoding UTF8 }

try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $manifestPath = Join-Path $InstallDir 'manifest.json'
  if (-not (Test-Path $manifestPath)) { throw "manifest.json not found in $InstallDir" }
  if (Test-Path (Join-Path $InstallDir '.git')) { Write-Log "skip: $InstallDir is a git working copy (use git pull there)"; exit 0 }

  $local = [version](Get-Content $manifestPath -Raw | ConvertFrom-Json).version
  $stamp = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  $raw = Invoke-WebRequest -UseBasicParsing -Uri "https://raw.githubusercontent.com/$Repo/$Branch/manifest.json?t=$stamp"
  $remote = [version]($raw.Content | ConvertFrom-Json).version

  if (-not $Force -and $remote -le $local) { Write-Log "up to date ($local)"; exit 0 }

  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("gsw-update-" + [guid]::NewGuid())
  New-Item -ItemType Directory -Path $tmp | Out-Null
  try {
    $zip = Join-Path $tmp 'src.zip'
    Invoke-WebRequest -UseBasicParsing -Uri "https://codeload.github.com/$Repo/zip/refs/heads/$Branch" -OutFile $zip
    Expand-Archive -Path $zip -DestinationPath $tmp -Force
    $src = Get-ChildItem -Path $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'manifest.json') } | Select-Object -First 1
    if (-not $src) { throw 'manifest.json not found in the downloaded archive' }
    $srcVer = [version](Get-Content (Join-Path $src.FullName 'manifest.json') -Raw | ConvertFrom-Json).version

    # Copy everything except manifest.json first, manifest.json last: the extension reloads when it
    # sees the new version, so all other files must already be in place by then.
    Get-ChildItem -Path $src.FullName -Recurse -File | Where-Object { $_.FullName -ne (Join-Path $src.FullName 'manifest.json') } | ForEach-Object {
      $rel = $_.FullName.Substring($src.FullName.Length).TrimStart('\', '/')
      $dst = Join-Path $InstallDir $rel
      New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dst) | Out-Null
      Copy-Item -LiteralPath $_.FullName -Destination $dst -Force
    }
    Copy-Item -LiteralPath (Join-Path $src.FullName 'manifest.json') -Destination $manifestPath -Force
    Write-Log "updated $local -> $srcVer"
  } finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
} catch {
  Write-Log "error: $($_.Exception.Message)"
  exit 1
}
