@echo off
rem Grafana Site Watch - started by Chrome for the extension's Update button (native messaging).
powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0native-host.ps1"
