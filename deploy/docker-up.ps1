[CmdletBinding()]
param(
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$RootDir = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$EnvFile = Join-Path $PSScriptRoot '.env.docker'
$ComposeFile = Join-Path $PSScriptRoot 'docker-compose.yml'

function Stop-WithMessage([string]$Message) {
    Write-Host "`n[danabet] ERROR: $Message" -ForegroundColor Red
    exit 1
}

function Invoke-DockerCompose([string[]]$ComposeArgs) {
    & docker compose --project-directory $RootDir --env-file $EnvFile -f $ComposeFile @ComposeArgs
    if ($LASTEXITCODE -ne 0) {
        Stop-WithMessage "docker compose failed with exit code $LASTEXITCODE. Check the output above."
    }
}

function New-SecretHex([int]$ByteCount = 32) {
    $Bytes = New-Object byte[] $ByteCount
    $Rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    try { $Rng.GetBytes($Bytes) } finally { $Rng.Dispose() }
    return ([System.BitConverter]::ToString($Bytes) -replace '-', '').ToLowerInvariant()
}

function Set-EnvValue([string]$Key, [string]$Value) {
    $Lines = @(Get-Content -LiteralPath $EnvFile)
    $Found = $false
    for ($Index = 0; $Index -lt $Lines.Count; $Index++) {
        if ($Lines[$Index] -match "^$([regex]::Escape($Key))=") {
            $Lines[$Index] = "$Key=$Value"
            $Found = $true
        }
    }
    if (-not $Found) { $Lines += "$Key=$Value" }
    $Utf8NoBom = New-Object System.Text.UTF8Encoding -ArgumentList $false
    [System.IO.File]::WriteAllLines($EnvFile, [string[]]$Lines, $Utf8NoBom)
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Stop-WithMessage 'Docker was not found. Install and start Docker Desktop, then rerun this script.'
}

& docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'Docker Engine is not running. Start Docker Desktop and make sure it is using Linux containers.'
}
& docker compose version *> $null
if ($LASTEXITCODE -ne 0) {
    Stop-WithMessage 'Docker Compose v2 is unavailable. Update Docker Desktop or install the Compose plugin.'
}

if (-not (Test-Path -LiteralPath $EnvFile)) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot '.env.docker.example') -Destination $EnvFile
    Write-Host "[danabet] Created $EnvFile with local test defaults."
}

foreach ($SecretName in @('JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET', 'ENCRYPTION_KEY', 'PROVIDER_MOCK_SECRET')) {
    $Match = Select-String -LiteralPath $EnvFile -Pattern "^$([regex]::Escape($SecretName))=(.*)$" | Select-Object -Last 1
    $CurrentValue = if ($Match) { $Match.Matches[0].Groups[1].Value } else { '' }
    if ([string]::IsNullOrWhiteSpace($CurrentValue) -or $CurrentValue -eq 'GENERATE_ME' -or $CurrentValue -like '*REPLACE_WITH*') {
        Set-EnvValue -Key $SecretName -Value (New-SecretHex)
    }
}

$PortMatch = Select-String -LiteralPath $EnvFile -Pattern '^APP_PORT=(\d+)$' | Select-Object -Last 1
$AppPort = if ($PortMatch) { [int]$PortMatch.Matches[0].Groups[1].Value } else { 8080 }
if ($AppPort -lt 1 -or $AppPort -gt 65535) { Stop-WithMessage 'APP_PORT must be a valid TCP port (1-65535).' }

Push-Location $RootDir
try {
    Write-Host "`n[danabet] Building and starting player app, API, and Socket.IO on port $AppPort..." -ForegroundColor Cyan
    if ($SkipBuild) {
        Invoke-DockerCompose @('up', '-d', '--remove-orphans')
    } else {
        Invoke-DockerCompose @('up', '-d', '--build', '--remove-orphans')
    }

    $BaseUrl = "http://127.0.0.1:$AppPort"
    Write-Host "[danabet] Waiting for API health at $BaseUrl ..."
    $Ready = $false
    for ($Attempt = 0; $Attempt -lt 60; $Attempt++) {
        try {
            $Response = Invoke-WebRequest -Uri "$BaseUrl/api/v1/health" -TimeoutSec 5 -UseBasicParsing
            if ($Response.StatusCode -eq 200) { $Ready = $true; break }
        } catch { }
        Start-Sleep -Seconds 2
    }

    if (-not $Ready) {
        Invoke-DockerCompose @('ps')
        Invoke-DockerCompose @('logs', '--tail=100', 'backend', 'frontend', 'gateway')
        Stop-WithMessage 'Health check did not pass within two minutes. Review the container logs above.'
    }

    try {
        $WebResponse = Invoke-WebRequest -Uri "$BaseUrl/" -TimeoutSec 15 -UseBasicParsing
        if ($WebResponse.StatusCode -ne 200) { Stop-WithMessage "Frontend returned HTTP $($WebResponse.StatusCode)." }
    } catch { Stop-WithMessage "Frontend smoke test failed: $($_.Exception.Message)" }

    try {
        $SocketResponse = Invoke-WebRequest -Uri "$BaseUrl/socket.io/?EIO=4&transport=polling&t=windows-smoke-test" -TimeoutSec 15 -UseBasicParsing
        if ($SocketResponse.StatusCode -ne 200) { Stop-WithMessage "Socket.IO handshake returned HTTP $($SocketResponse.StatusCode)." }
    } catch { Stop-WithMessage "Socket.IO smoke test failed: $($_.Exception.Message)" }

    Write-Host "`n[danabet] Deployment is running and smoke checks passed." -ForegroundColor Green
    Write-Host "  App:      $BaseUrl"
    Write-Host "  API:      $BaseUrl/api/v1/health"
    Write-Host '  Socket.IO: handshake returned HTTP 200'
    Write-Host "`nSeeded demo credentials are in README.md. This is a test deployment; don't expose it for real-money use."
    Write-Host "Stop (preserve database): docker compose --env-file `"$EnvFile`" -f `"$ComposeFile`" down"
} finally {
    Pop-Location
}
