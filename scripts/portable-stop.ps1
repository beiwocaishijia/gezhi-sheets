$ErrorActionPreference = 'Stop'
$gezhiNode = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'runtime\node.exe'))
$gezhiData = if ($env:CE_LAB_DATA_DIR) { $env:CE_LAB_DATA_DIR } else { Join-Path $env:LOCALAPPDATA 'CE-Lab' }
if (!(Test-Path -LiteralPath $gezhiData)) { exit 0 }
Get-ChildItem -LiteralPath $gezhiData -Filter 'server-*.pid.json' -File | ForEach-Object {
    $gezhiRecordFile = $_.FullName
    $gezhiRecord = Get-Content -LiteralPath $gezhiRecordFile -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($gezhiRecord.executable -eq $gezhiNode) {
        $gezhiProcess = Get-Process -Id $gezhiRecord.id -ErrorAction SilentlyContinue
        if ($gezhiProcess -and $gezhiProcess.Path -eq $gezhiNode) { Stop-Process -Id $gezhiProcess.Id }
        Remove-Item -LiteralPath $gezhiRecordFile -Force
    }
}
Write-Output '本目录启动的格知 AI 服务已停止。'
