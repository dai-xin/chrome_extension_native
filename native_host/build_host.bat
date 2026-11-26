@echo off
chcp 65001 >nul
echo [INFO] Compiling NativeHost.cs ...
set "CSC=C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" (
    set "CSC=C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe"
)
if not exist "%CSC%" (
    echo [ERROR] csc.exe not found!
    pause
    exit /b 1
)

cd /d "%~dp0"
"%CSC%" /nologo /target:exe /out:gwq_native_host.exe /optimize+ NativeHost.cs
if %errorlevel% equ 0 (
    echo [SUCCESS] gwq_native_host.exe compiled successfully.
) else (
    echo [ERROR] Compilation failed.
    pause
    exit /b 1
)
