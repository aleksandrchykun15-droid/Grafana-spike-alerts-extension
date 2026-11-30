# Grafana Site Watch - native messaging host for the extension's "Update" button.
# Chrome starts it (through native-host.cmd) for each message and talks over stdin/stdout:
# a 4-byte little-endian length, then UTF-8 JSON. Nothing else may be written to stdout.
#   {"cmd":"check"}  -> {status, local, remote, message}   (status: up-to-date | available | git | error)
#   {"cmd":"update"} -> {status, local, remote, message}   (status: updated | up-to-date | git | error)
# Registered for the current user by install-updater.ps1.

$ErrorActionPreference = 'Stop'
$stdin = [Console]::OpenStandardInput()
$stdout = [Console]::OpenStandardOutput()

function Read-Message {
  $len = New-Object byte[] 4
  $n = 0
  while ($n -lt 4) { $r = $stdin.Read($len, $n, 4 - $n); if ($r -le 0) { return $null }; $n += $r }
  $size = [BitConverter]::ToInt32($len, 0)
  $buf = New-Object byte[] $size
  $off = 0
  while ($off -lt $size) { $r = $stdin.Read($buf, $off, $size - $off); if ($r -le 0) { break }; $off += $r }
  return ([Text.Encoding]::UTF8.GetString($buf, 0, $off) | ConvertFrom-Json)
}

function Send-Message([string]$json) {
  $b = [Text.Encoding]::UTF8.GetBytes($json)
  $stdout.Write([BitConverter]::GetBytes([int]$b.Length), 0, 4)
  $stdout.Write($b, 0, $b.Length)
  $stdout.Flush()
}

try {
  $msg = Read-Message
  if (-not $msg) { exit 0 }
  $updater = Join-Path $PSScriptRoot 'update.ps1'
  $installDir = Split-Path -Parent $PSScriptRoot
  switch ($msg.cmd) {
    'check'  { $out = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $updater -InstallDir $installDir -CheckOnly -Json }
    'update' { $out = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $updater -InstallDir $installDir -Json }
    default  { $out = '{"status":"error","message":"unknown command"}' }
  }
  $line = @($out | Where-Object { $_ -match '^\s*\{' }) | Select-Object -Last 1
  if (-not $line) { $line = '{"status":"error","message":"updater gave no answer"}' }
  Send-Message $line
} catch {
  Send-Message (@{ status = 'error'; message = $_.Exception.Message } | ConvertTo-Json -Compress)
}
