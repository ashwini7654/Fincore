# FinCore PostgreSQL (pgvector) Backup Script with SHA-256 Checksum
param(
  [string]$Container = "fincore-postgres",
  [string]$DbUser = "fincore",
  [string]$DbName = "fincore_db",
  [string]$OutDir = "backups",
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backupFile = Join-Path $OutDir "fincore-$DbName-$timestamp.sql"
$checksumFile = "$backupFile.sha256"

if ($DryRun) {
  Write-Host "[DRY-RUN] Would create backup: $backupFile" -ForegroundColor Cyan
  Write-Host "[DRY-RUN] Would run: docker exec $Container pg_dump -U $DbUser -d $DbName --clean --if-exists"
  Write-Host "[DRY-RUN] Would write SHA-256 checksum: $checksumFile"
  exit 0
}

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
docker exec $Container pg_dump -U $DbUser -d $DbName --clean --if-exists > $backupFile
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed" }

$hash = (Get-FileHash -Path $backupFile -Algorithm SHA256).Hash.ToLower()
"$hash  $(Split-Path -Leaf $backupFile)" | Set-Content -Path $checksumFile -Encoding ascii

Write-Host "[OK] Backup created: $backupFile" -ForegroundColor Green
Write-Host "[OK] Checksum saved: $checksumFile ($hash)" -ForegroundColor Green

