# FinCore Container Stack Smoke Test (Windows PowerShell)
param(
  [int]$WebPort = 3000,
  [int]$ApiPort = 4000,
  [int]$AnalyticsPort = 8000
)

$ErrorActionPreference = "Stop"
$failed = 0

function Check-Step([string]$Name, [scriptblock]$Action) {
  try {
    & $Action
    Write-Host "[PASS] $Name" -ForegroundColor Green
  } catch {
    Write-Host "[FAIL] $Name - $($_.Exception.Message)" -ForegroundColor Red
    $script:failed++
  }
}

Write-Host "=== FinCore Stack Smoke Test ===" -ForegroundColor Cyan

Check-Step "Compose config validates" {
  docker compose config | Out-Null
}

Check-Step "Postgres pg_isready" {
  docker exec fincore-postgres pg_isready -U fincore -d fincore_db | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "pg_isready failed" }
}

Check-Step "Redis PING" {
  $pong = docker exec fincore-redis redis-cli ping
  if ($pong -notmatch "PONG") { throw "Unexpected reply: $pong" }
}

Check-Step "API /health" {
  $res = Invoke-RestMethod "http://localhost:$ApiPort/health" -TimeoutSec 5
  if ($res.status -ne "ok") { throw "Unexpected status: $($res.status)" }
}

Check-Step "Analytics /health" {
  $res = Invoke-RestMethod "http://localhost:$AnalyticsPort/health" -TimeoutSec 5
  if ($res.status -ne "ok") { throw "Unexpected status: $($res.status)" }
}

Check-Step "Web UI HTTP 200" {
  $resp = Invoke-WebRequest "http://localhost:$WebPort/" -UseBasicParsing -TimeoutSec 5
  if ($resp.StatusCode -ne 200) { throw "HTTP $($resp.StatusCode)" }
}

if ($failed -gt 0) {
  Write-Host "Smoke test failed ($failed check(s))." -ForegroundColor Red
  exit 1
}

Write-Host "All smoke checks passed!" -ForegroundColor Green

