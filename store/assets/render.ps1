# Renders the store images from the HTML mock-ups with headless Chrome.
#   powershell -ExecutionPolicy Bypass -File store\assets\render.ps1
$ErrorActionPreference = 'Stop'
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") |
  Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $chrome) { throw 'chrome.exe not found' }
$profile = Join-Path ([IO.Path]::GetTempPath()) ('gsw-render-' + [guid]::NewGuid())
try {
  foreach ($job in @(@('screenshot.html', 'screenshot-1280x800.png', '1280,800'), @('promo-small.html', 'promo-440x280.png', '440,280'))) {
    $src = (Join-Path $PSScriptRoot $job[0]) -replace '\\', '/'
    $out = Join-Path $PSScriptRoot $job[1]
    # Start-Process: chrome logs to stderr, which Windows PowerShell would treat as an error.
    $args = @('--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', "--user-data-dir=`"$profile`"",
              "--window-size=$($job[2])", "--screenshot=`"$out`"", "file:///$src")
    Start-Process -FilePath $chrome -ArgumentList $args -Wait -WindowStyle Hidden
    Write-Output "$out  $((Get-Item $out).Length) bytes"
  }
} finally { Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction SilentlyContinue }
