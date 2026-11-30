# Grafana Site Watch - turn automatic updates on (or off with -Uninstall).
# Creates a Windows scheduled task for the current user (no admin rights needed) that runs
# update.ps1 at logon and every hour. Run once from the extension folder:
#   powershell -ExecutionPolicy Bypass -File tools\install-updater.ps1
#   powershell -ExecutionPolicy Bypass -File tools\install-updater.ps1 -Uninstall

param([switch]$Uninstall)

$ErrorActionPreference = 'Stop'
$TaskName = 'GrafanaSiteWatch-Update'

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Output "Automatic updates turned off (task $TaskName removed)."
  exit 0
}

$updater = Join-Path $PSScriptRoot 'update.ps1'
if (-not (Test-Path $updater)) { throw "update.ps1 not found next to this script" }

# conhost --headless (Windows 10 21H2+ / 11) runs PowerShell without flashing a console window.
$psArgs = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$updater`""
$conhost = Join-Path $env:WINDIR 'System32\conhost.exe'
$build = [Environment]::OSVersion.Version.Build
if ((Test-Path $conhost) -and $build -ge 19044) {
  $action = New-ScheduledTaskAction -Execute $conhost -Argument "--headless powershell.exe $psArgs"
} else {
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $psArgs
}

$user = "$env:USERDOMAIN\$env:USERNAME"
$atLogon = New-ScheduledTaskTrigger -AtLogOn -User $user
$hourly = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Hours 1) -RepetitionDuration (New-TimeSpan -Days 3650)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger @($atLogon, $hourly) -Settings $settings -Principal $principal `
  -Description 'Updates the Grafana Site Watch Chrome extension from GitHub.' -Force | Out-Null

Write-Output "Automatic updates turned on: task $TaskName checks GitHub at logon and every hour."
Write-Output "Checking now..."
& $updater
