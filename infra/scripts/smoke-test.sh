#!/usr/bin/env bash
set -euo pipefail

WEB_PORT="${WEB_PORT:-3000}"
API_PORT="${API_PORT:-4000}"
ANALYTICS_PORT="${ANALYTICS_PORT:-8000}"

echo "=== FinCore Stack Smoke Test ==="

docker compose config > /dev/null
echo "[PASS] Compose config validates"

docker exec fincore-postgres pg_isready -U "${POSTGRES_USER:-fincore}" -d "${POSTGRES_DB:-fincore_db}" > /dev/null
echo "[PASS] Postgres pg_isready"

redis_reply="$(docker exec fincore-redis redis-cli ping)"
[[ "${redis_reply}" == "PONG" ]]
echo "[PASS] Redis PING"

curl -fsS "http://127.0.0.1:${API_PORT}/health" | grep -q '"status":"ok"'
echo "[PASS] API /health"

curl -fsS "http://127.0.0.1:${ANALYTICS_PORT}/health" | grep -q '"status":"ok"'
echo "[PASS] Analytics /health"

curl -fsS -o /dev/null -w "%{http_code}" "http://127.0.0.1:${WEB_PORT}/" | grep -q '^200$'
echo "[PASS] Web UI HTTP 200"

echo "All smoke checks passed!"

