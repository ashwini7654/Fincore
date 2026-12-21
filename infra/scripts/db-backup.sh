#!/usr/bin/env bash
set -euo pipefail

CONTAINER="${POSTGRES_CONTAINER:-fincore-postgres}"
DB_USER="${POSTGRES_USER:-fincore}"
DB_NAME="${POSTGRES_DB:-fincore_db}"
OUT_DIR="${BACKUP_DIR:-backups}"
DRY_RUN=false

if [[ "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=true
fi

TIMESTAMP="$(date -u +%Y%m%d-%H%M%S)"
BACKUP_FILE="${OUT_DIR}/fincore-${DB_NAME}-${TIMESTAMP}.sql"
CHECKSUM_FILE="${BACKUP_FILE}.sha256"

if [[ "${DRY_RUN}" == true ]]; then
  echo "[DRY-RUN] Would create backup: ${BACKUP_FILE}"
  echo "[DRY-RUN] Would write checksum: ${CHECKSUM_FILE}"
  exit 0
fi

mkdir -p "${OUT_DIR}"
docker exec "${CONTAINER}" pg_dump -U "${DB_USER}" -d "${DB_NAME}" --clean --if-exists > "${BACKUP_FILE}"
sha256sum "${BACKUP_FILE}" > "${CHECKSUM_FILE}"
echo "[OK] Backup created: ${BACKUP_FILE}"
echo "[OK] Checksum saved: ${CHECKSUM_FILE}"

