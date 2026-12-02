$ErrorActionPreference = 'Stop'

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Error "未检测到 Node.js，请先安装 Node.js 18+：https://nodejs.org/"
    exit 1
}

& node "$PSScriptRoot\deploy-pages.mjs" @args
exit $LASTEXITCODE
