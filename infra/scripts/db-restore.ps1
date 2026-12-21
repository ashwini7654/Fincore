# FinCore PostgreSQL (pgvector) Restore Script with Integrity Checksum Guard
param(
  [Parameter(Mandatory = $true)][string]$BackupFile,
  [string]$Container = "fincore-postgres",
  [string]$DbUser = "fincore",
  [string]$DbName = "fincore_db",
  [switch]$DryRun,
  [switch]$Force
)

$ErrorActionPreference = "Stop"
$checksumFile = "$BackupFile.sha256"

if ($DryRun) {
  Write-Host "[DRY-RUN] Would verify checksum file: $checksumFile" -ForegroundColor Cyan
  Write-Host "[DRY-RUN] Would restore $BackupFile into $Container ($DbName) as $DbUser"
  exit 0
}

if (-not (Test-Path $BackupFile)) { throw "Backup file not found: $BackupFile" }
if (-not (Test-Path $checksumFile)) { throw "Missing checksum file: $checksumFile" }

$expected = ((Get-Content $checksumFile -Raw).Trim() -split "\s+")[0].ToLower()
$actual = (Get-FileHash -Path $BackupFile -Algorithm SHA256).Hash.ToLower()
if ($expected -ne $actual) {
  throw "Checksum mismatch! Refusing restore (expected=$expected actual=$actual)."
}
Write-Host "[OK] SHA-256 checksum verified." -ForegroundColor Green

if (-not $Force) {
  $answer = Read-Host "Type RESTORE to overwrite database '$DbName'"
  if ($answer -ne "RESTORE") { throw "Restore aborted by user." }
}

Get-Content -Raw $BackupFile | docker exec -i $Container psql -U $DbUser -d $DbName
if ($LASTEXITCODE -ne 0) { throw "Restore failed" }
Write-Host "[OK] Restore completed into $DbName." -ForegroundColor Green

