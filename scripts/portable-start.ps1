param([switch]$NoBrowser, [ValidateRange(1024,65524)][int]$Port = 8001)
$ErrorActionPreference = 'Stop'
$gezhiRoot = $PSScriptRoot
$gezhiNode = Join-Path $gezhiRoot 'runtime\node.exe'
$gezhiEntry = Join-Path $gezhiRoot 'server\index.cjs'
if (!(Test-Path -LiteralPath $gezhiNode) -or !(Test-Path -LiteralPath $gezhiEntry)) { throw '请先完整解压下载包，再运行启动程序。' }
$gezhiVersion = (Get-Content -LiteralPath (Join-Path $gezhiRoot 'build-manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
$gezhiPort = $Port
while ($gezhiPort -le ($Port + 10)) {
    try {
        $gezhiExisting = Invoke-RestMethod -Uri "http://127.0.0.1:$gezhiPort/api/health" -TimeoutSec 2
        if ($gezhiExisting.app -eq '格知 AI' -and $gezhiExisting.release -eq $gezhiVersion) {
            if (!$NoBrowser) { Start-Process "http://127.0.0.1:$gezhiPort" }
            exit 0
        }
    } catch { }
    $gezhiProbe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $gezhiPort)
    try { $gezhiProbe.Start(); $gezhiProbe.Stop(); break } catch { $gezhiProbe.Stop(); $gezhiPort++ }
}
if ($gezhiPort -gt ($Port + 10)) { throw '启动端口均被占用，请关闭旧服务后重试。' }
$gezhiData = if ($env:CE_LAB_DATA_DIR) { $env:CE_LAB_DATA_DIR } else { Join-Path $env:LOCALAPPDATA 'CE-Lab' }
New-Item -ItemType Directory -Path $gezhiData -Force | Out-Null
$env:PORT = "$gezhiPort"
$gezhiProcess = Start-Process -FilePath $gezhiNode -ArgumentList @('"' + $gezhiEntry + '"') -WorkingDirectory $gezhiRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $gezhiData "server-$gezhiPort.log") -RedirectStandardError (Join-Path $gezhiData "server-$gezhiPort.error.log")
for ($gezhiAttempt = 0; $gezhiAttempt -lt 50; $gezhiAttempt++) {
    if ($gezhiProcess.HasExited) { throw "启动失败，请查看 $gezhiData\server-$gezhiPort.error.log" }
    try {
        $gezhiHealth = Invoke-RestMethod -Uri "http://127.0.0.1:$gezhiPort/api/health" -TimeoutSec 1
        if ($gezhiHealth.ok) {
            @{ id = $gezhiProcess.Id; executable = $gezhiNode; port = $gezhiPort } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $gezhiData "server-$gezhiPort.pid.json") -Encoding UTF8
            if (!$NoBrowser) { Start-Process "http://127.0.0.1:$gezhiPort" }
            Write-Output "http://127.0.0.1:$gezhiPort"
            exit 0
        }
    } catch { }
    Start-Sleep -Milliseconds 200
}
throw "启动超时，请查看 $gezhiData\server-$gezhiPort.error.log"
