@echo off
chcp 65001 >nul
echo ========================================================
echo       注销 Chrome Native Messaging Host
echo ========================================================
echo.

set "HOST_NAME=com.bank.gwq.native"

echo 正在从 Chrome 注册表移除...
reg delete "HKCU\Software\Google\Chrome\NativeMessagingHosts\%HOST_NAME%" /f >nul 2>&1

echo 正在从 Edge 注册表移除...
reg delete "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\%HOST_NAME%" /f >nul 2>&1

echo [完成] 已注销 %HOST_NAME% 注册表关联。
pause
