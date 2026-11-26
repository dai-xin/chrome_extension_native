@echo off
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0register_host.ps1"
if %errorlevel% neq 0 (
    echo [ERROR] Failed to register.
) else (
    echo [OK] Done.
)
pause
