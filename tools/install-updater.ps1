# Grafana Site Watch - set up updates (current user only, no admin rights needed).
#
#   powershell -ExecutionPolicy Bypass -File tools\install-updater.ps1
#       Enables the "Update" button in the extension: registers a Chrome native messaging host
#       (HKCU registry key + a JSON file in %LOCALAPPDATA%\GrafanaSiteWatch) that runs update.ps1.
#   ... -AutoHourly     also update automatically: scheduled task at logon and every hour
#   ... -ExtensionId X  extension ID, if it can't be worked out from the folder path
#                       (the popup shows the ID when updates are not set up)
#   ... -Uninstall      remove both
#
# Load the extension in Chrome (Load unpacked) BEFORE running this.

param([switch]$AutoHourly, [string[]]$ExtensionId, [switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$HostName = 'grafana_site_watch.updater'
$TaskName = 'GrafanaSiteWatch-Update'
$RegKey = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName"
$dataDir = Join-Path $env:LOCALAPPDATA 'GrafanaSiteWatch'
$hostJson = Join-Path $dataDir "$HostName.json"
$installDir = Split-Path -Parent $PSScriptRoot

if ($Uninstall) {
  Remove-Item -Path $RegKey -Force -ErrorAction SilentlyContinue
  Remove-Item -Path $hostJson -Force -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Output 'Updates turned off (Update button host and scheduled task removed).'
  exit 0
}

# ---- extension ID ----
# Chrome names an unpacked extension after its folder: SHA-256 of the full path (UTF-16LE),
# first 32 hex digits mapped 0-f -> a-p. The path is hashed exactly as it was picked in
# "Load unpacked", so allow the typed form and the on-disk letter case.
function Get-UnpackedId([string]$path) {
  $sha = [Security.Cryptography.SHA256]::Create()
  $hex = -join ($sha.ComputeHash([Text.Encoding]::Unicode.GetBytes($path)) | ForEach-Object { $_.ToString('x2') })
  -join ($hex.Substring(0, 32).ToCharArray() | ForEach-Object { [char](97 + [Convert]::ToInt32([string]$_, 16)) })
}
function Get-DiskCasePath([string]$path) {
  $item = Get-Item -LiteralPath $path
  $parts = @()
  while ($item.Parent) {
    $parts = ,(Get-ChildItem -LiteralPath $item.Parent.FullName -Force | Where-Object { $_.Name -eq $item.Name } | Select-Object -First 1).Name + $parts
    $item = $item.Parent
  }
  $root = $item.FullName.ToUpper()
  return (Join-Path $root ($parts -join '\'))
}
$ids = @()
if ($ExtensionId) { $ids += $ExtensionId }
foreach ($p in @($installDir, (Get-DiskCasePath $installDir))) { $ids += Get-UnpackedId $p.TrimEnd('\') }
$ids = $ids | Where-Object { $_ -match '^[a-p]{32}$' } | Select-Object -Unique

# ---- native messaging host (Update button) ----
New-Item -ItemType Directory -Force -Path $dataDir | Out-Null
$manifest = [ordered]@{
  name = $HostName
  description = 'Grafana Site Watch updater'
  path = (Join-Path $PSScriptRoot 'native-host.cmd')
  type = 'stdio'
  allowed_origins = @($ids | ForEach-Object { "chrome-extension://$_/" })
}
$manifest | ConvertTo-Json | Set-Content -Path $hostJson -Encoding UTF8
New-Item -Path $RegKey -Force | Out-Null
Set-Item -Path $RegKey -Value $hostJson
Write-Output "Update button enabled for extension ID(s): $($ids -join ', ')"
Write-Output 'If the popup still says updates are not set up, run this again with -ExtensionId <ID from the popup>.'

# ---- optional hourly auto-update ----
if ($AutoHourly) {
  $updater = Join-Path $PSScriptRoot 'update.ps1'
  $psArgs = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$updater`""
  $conhost = Join-Path $env:WINDIR 'System32\conhost.exe'
  if ((Test-Path $conhost) -and [Environment]::OSVersion.Version.Build -ge 19044) {
    $action = New-ScheduledTaskAction -Execute $conhost -Argument "--headless powershell.exe $psArgs"
  } else {
    $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $psArgs
  }
  $user = "$env:USERDOMAIN\$env:USERNAME"
  $triggers = @(
    (New-ScheduledTaskTrigger -AtLogOn -User $user),
    (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Hours 1) -RepetitionDuration (New-TimeSpan -Days 3650))
  )
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $triggers -Settings $settings -Principal $principal `
    -Description 'Updates the Grafana Site Watch Chrome extension from GitHub.' -Force | Out-Null
  Write-Output "Automatic updates on: task $TaskName checks GitHub at logon and every hour."
} else {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
}
