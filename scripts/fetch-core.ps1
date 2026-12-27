param(
    [switch]$Force
)

$ErrorActionPreference = "Stop"

$xrayVersion = "v26.12.22"
$xrayVersionNumber = "26.12.22"
$tunVersion = "v2.7.0"

New-Item -ItemType Directory -Force -Path "src-tauri/binaries", "src-tauri/resources" | Out-Null

$xrayExe = "src-tauri/binaries/xray-x86_64-pc-windows-msvc.exe"
$requiredResources = @(
    "src-tauri/resources/wintun.dll",
    "src-tauri/resources/geoip.dat",
    "src-tauri/resources/geosite.dat"
)

$needXray = $Force.IsPresent -or -not (Test-Path $xrayExe)
if (-not $needXray) {
    foreach ($res in $requiredResources) {
        if (-not (Test-Path $res)) {
            $needXray = $true
            break
        }
    }
}
if (-not $needXray) {
    try {
        $verOutput = (& $xrayExe version 2>&1 | Out-String)
        if ($verOutput -notmatch [regex]::Escape($xrayVersionNumber)) {
            Write-Host "Detected stale Xray-core binary (expected $xrayVersionNumber); refreshing..."
            $needXray = $true
        }
    } catch {
        $needXray = $true
    }
}

if ($needXray) {
    Write-Host "Downloading Xray-core $xrayVersion..."
    $xrayZip = Join-Path $env:TEMP "Xray-windows-64.zip"
    $xrayDir = Join-Path $env:TEMP "xray-extract"
    if (Test-Path $xrayDir) { Remove-Item -Recurse -Force $xrayDir }
    if (Test-Path $xrayZip) { Remove-Item -Force $xrayZip }

    Invoke-WebRequest -Uri "https://github.com/XTLS/Xray-core/releases/download/$xrayVersion/Xray-windows-64.zip" -OutFile $xrayZip
    Expand-Archive -Path $xrayZip -DestinationPath $xrayDir -Force
    Copy-Item (Join-Path $xrayDir "xray.exe") $xrayExe -Force
    Copy-Item (Join-Path $xrayDir "wintun.dll") "src-tauri/resources/wintun.dll" -Force
    Copy-Item (Join-Path $xrayDir "geoip.dat") "src-tauri/resources/geoip.dat" -Force
    Copy-Item (Join-Path $xrayDir "geosite.dat") "src-tauri/resources/geosite.dat" -Force

    Remove-Item -Recurse -Force $xrayDir -ErrorAction SilentlyContinue
    Remove-Item -Force $xrayZip -ErrorAction SilentlyContinue

    $verifiedVer = (& $xrayExe version 2>&1 | Out-String)
    if ($verifiedVer -notmatch [regex]::Escape($xrayVersionNumber)) {
        throw "Downloaded Xray-core version mismatch! Expected $xrayVersionNumber, got: $verifiedVer"
    }
    Write-Host "Verified Xray-core: $($verifiedVer.Trim().Split("`n")[0])"
} else {
    Write-Host "Xray-core $xrayVersion and resources already up to date."
}

$tunExe = "src-tauri/binaries/tun2socks-x86_64-pc-windows-msvc.exe"
$tunStamp = "src-tauri/binaries/.tun2socks-version"
$needTun = $Force.IsPresent -or -not (Test-Path $tunExe) -or -not (Test-Path $tunStamp)
if (-not $needTun) {
    $recordedTun = (Get-Content -Path $tunStamp -Raw -ErrorAction SilentlyContinue)
    if (-not $recordedTun -or $recordedTun.Trim() -ne $tunVersion) {
        $needTun = $true
    }
}

if ($needTun) {
    Write-Host "Downloading tun2socks $tunVersion..."
    $tunZip = Join-Path $env:TEMP "tun2socks-windows-amd64.zip"
    $tunDir = Join-Path $env:TEMP "tun2socks-extract"
    if (Test-Path $tunDir) { Remove-Item -Recurse -Force $tunDir }
    if (Test-Path $tunZip) { Remove-Item -Force $tunZip }

    Invoke-WebRequest -Uri "https://github.com/xjasonlyu/tun2socks/releases/download/$tunVersion/tun2socks-windows-amd64.zip" -OutFile $tunZip
    Expand-Archive -Path $tunZip -DestinationPath $tunDir -Force
    Copy-Item (Join-Path $tunDir "tun2socks-windows-amd64.exe") $tunExe -Force
    Set-Content -Path $tunStamp -Value $tunVersion -NoNewline

    Remove-Item -Recurse -Force $tunDir -ErrorAction SilentlyContinue
    Remove-Item -Force $tunZip -ErrorAction SilentlyContinue
} else {
    Write-Host "tun2socks $tunVersion already up to date."
}

Write-Host "All Windows core binaries and resources ready."
