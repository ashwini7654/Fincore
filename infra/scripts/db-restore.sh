#!/usr/bin/env bash
set -euo pipefail

BACKUP_FILE="${1:-}"
DRY_RUN=false
if [[ "${2:-}" == "--dry-run" || "${1:-}" == "--dry-run" ]]; then
  DRY_RUN=true
fi

if [[ "${DRY_RUN}" == true ]]; then
  echo "[DRY-RUN] Would verify SHA-256 checksum and restore backup safely."
  exit 0
fi

CONTAINER="${POSTGRES_CONTAINER:-fincore-postgres}"
DB_USER="${POSTGRES_USER:-fincore}"
DB_NAME="${POSTGRES_DB:-fincore_db}"

[[ -f "${BACKUP_FILE}" ]] || { echo "Backup file not found: ${BACKUP_FILE}"; exit 1; }
[[ -f "${BACKUP_FILE}.sha256" ]] || { echo "Missing checksum file: ${BACKUP_FILE}.sha256"; exit 1; }

sha256sum -c "${BACKUP_FILE}.sha256"
docker exec -i "${CONTAINER}" psql -U "${DB_USER}" -d "${DB_NAME}" < "${BACKUP_FILE}"
echo "[OK] Restore completed into ${DB_NAME}."

