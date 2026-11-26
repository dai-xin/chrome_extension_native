# Register Chrome & Edge Native Messaging Host
$ErrorActionPreference = "Stop"

$HostName = "com.bank.gwq.native"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$HostExe = Join-Path $ScriptDir "gwq_native_host.exe"
$ManifestJson = Join-Path $ScriptDir "$HostName.json"
$ExtId = "gdcojmniogkodfpnodkfmndjolchefom"

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "       Registering Chrome Native Messaging Host         " -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan

# 1. 检查是否存在 exe
if (-not (Test-Path $HostExe)) {
    Write-Host "[INFO] gwq_native_host.exe not found, compiling..." -ForegroundColor Yellow
    $csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    if (-not (Test-Path $csc)) {
        $csc = "C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe"
    }
    $csFile = Join-Path $ScriptDir "NativeHost.cs"
    & $csc /nologo /target:exe /out:$HostExe /optimize+ $csFile
}

if (-not (Test-Path $HostExe)) {
    Write-Error "Failed to locate or compile $HostExe"
}

# 2. 生成 JSON 清单文件
$escapedExe = $HostExe.Replace("\", "\\")
$manifestContent = @"
{
  "name": "$HostName",
  "description": "Bank GWQ Native Messaging Host",
  "path": "$escapedExe",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://$ExtId/"
  ]
}
"@

[System.IO.File]::WriteAllText($ManifestJson, $manifestContent, [System.Text.Encoding]::UTF8)
Write-Host "[1/3] Manifest file written to: $ManifestJson" -ForegroundColor Green

# 3. 注册到 Chrome 和 Edge 的注册表
$chromeRegPath = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName"
if (-not (Test-Path $chromeRegPath)) {
    New-Item -Path $chromeRegPath -Force | Out-Null
}
Set-ItemProperty -Path $chromeRegPath -Name "(Default)" -Value $ManifestJson
Write-Host "[2/3] Registered to Google Chrome HKCU registry" -ForegroundColor Green

$edgeRegPath = "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\$HostName"
try {
    if (-not (Test-Path $edgeRegPath)) {
        New-Item -Path $edgeRegPath -Force | Out-Null
    }
    Set-ItemProperty -Path $edgeRegPath -Name "(Default)" -Value $ManifestJson
    Write-Host "[3/3] Registered to Microsoft Edge HKCU registry" -ForegroundColor Green
} catch {
    Write-Host "[INFO] Skipped Edge registry (optional)" -ForegroundColor Gray
}

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "SUCCESS! Native Messaging Host registered." -ForegroundColor Green
Write-Host "Host Name: $HostName"
Write-Host "Host Exe : $HostExe"
Write-Host "Allowed  : chrome-extension://$ExtId/"
Write-Host "========================================================" -ForegroundColor Cyan
