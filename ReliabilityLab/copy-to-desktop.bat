@echo off
setlocal
set "RLAB_SOURCE=%~dp0"
powershell.exe -NoProfile -Command "$src=(Resolve-Path -LiteralPath $env:RLAB_SOURCE).Path; $desktop=[Environment]::GetFolderPath('Desktop'); $out=Join-Path $desktop 'ReliabilityLab-Course'; if(Test-Path -LiteralPath $out){$out=Join-Path $desktop ('ReliabilityLab-Course-'+(Get-Date -Format yyyyMMdd-HHmmss))}; New-Item -ItemType Directory -Path $out -ErrorAction Stop | Out-Null; Get-ChildItem -LiteralPath $src -Force | Where-Object {$_.Name -notin '.git','.venv','__pycache__','node_modules'} | Copy-Item -Destination $out -Recurse -ErrorAction Stop; Write-Host $out; Invoke-Item -LiteralPath $out"
if errorlevel 1 pause
