#!/usr/bin/env bash
# Smart Catering — Automated Staging Deployment Script (OPS-07 / Issue #70)
# Runs on Proxmox CT 103 via GitHub Actions self-hosted runner or manual operator invocation.
# Safety guarantees:
#   - Never prints .env contents, DATABASE_URL, tokens, or API keys.
#   - Never removes Docker volumes (PostgreSQL, ChromaDB, WAHA data stay persistent).
#   - Caps Docker BuildKit cache and prunes dangling images/containers to prevent CT disk exhaustion.

set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-/opt/smart-catering/smart-catering}"
DEPLOY_BRANCH="${DEPLOY_BRANCH:-dev}"
TARGET_SHA="${TARGET_SHA:-}"
ENV_FILE="${ENV_FILE:-.env}"
COMPOSE_FILE="${COMPOSE_FILE:-infra/docker/compose.vps.yaml}"
SKIP_MIGRATE="${SKIP_MIGRATE:-false}"
HEALTH_WAIT_SECONDS="${HEALTH_WAIT_SECONDS:-120}"
DOCKER_BUILD_CACHE_KEEP="${DOCKER_BUILD_CACHE_KEEP:-4GB}"
LOCK_FILE="${LOCK_FILE:-/tmp/smart-catering-deploy.lock}"

if [[ ! "${DOCKER_BUILD_CACHE_KEEP}" =~ ^[0-9]+(\.[0-9]+)?(B|KB|MB|GB|TB|kB|KiB|MiB|GiB)?$ ]]; then
  echo "ERROR: Invalid DOCKER_BUILD_CACHE_KEEP value: ${DOCKER_BUILD_CACHE_KEEP}" >&2
  exit 1
fi

for bin in git docker curl; do
  if ! command -v "${bin}" >/dev/null 2>&1; then
    echo "ERROR: Required command '${bin}' is not installed on this host." >&2
    exit 1
  fi
done

if [[ ! -d "${DEPLOY_DIR}/.git" ]]; then
  echo "ERROR: Git repository not found at DEPLOY_DIR=${DEPLOY_DIR}." >&2
  exit 1
fi

cd "${DEPLOY_DIR}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "ERROR: ${DEPLOY_DIR}/${ENV_FILE} not found. Provision .env before deploying." >&2
  exit 1
fi

if command -v flock >/dev/null 2>&1; then
  exec 9>"${LOCK_FILE}"
  if ! flock -w 300 9; then
    echo "ERROR: Another deployment is still holding ${LOCK_FILE} after 300s." >&2
    exit 1
  fi
fi

read_env_value() {
  local key="$1"
  grep -E "^${key}=" "${ENV_FILE}" \
    | tail -n 1 \
    | cut -d '=' -f 2- \
    | tr -d '\r' \
    | sed -E "s/^['\"]|['\"]$//g" || true
}

echo "[1/7] Syncing repository at ${DEPLOY_DIR} (branch: ${DEPLOY_BRANCH})..."
PREV_SHA="$(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
git fetch --prune origin "${DEPLOY_BRANCH}"

if [[ -n "${TARGET_SHA}" ]]; then
  if ! git cat-file -e "${TARGET_SHA}^{commit}" 2>/dev/null; then
    git fetch origin "${TARGET_SHA}"
  fi
  git checkout -B "${DEPLOY_BRANCH}" "${TARGET_SHA}"
  git reset --hard "${TARGET_SHA}"
else
  git checkout -B "${DEPLOY_BRANCH}" "origin/${DEPLOY_BRANCH}"
  git reset --hard "origin/${DEPLOY_BRANCH}"
fi

NEW_SHA="$(git rev-parse --short HEAD)"
echo "  OK: Deploying commit ${NEW_SHA} (previous: ${PREV_SHA})."

COMPOSE_CMD=(docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}")
if docker ps --filter "name=smart-catering-vps-waha-1" --filter "status=running" -q | grep -q .; then
  COMPOSE_CMD+=(--profile waha)
  echo "  INFO: Detected active WAHA container; preserving --profile waha."
fi

echo "[2/7] Validating resolved Docker Compose configuration..."
"${COMPOSE_CMD[@]}" config --quiet
echo "  OK: Compose configuration is valid."

echo "[3/7] Building updated application images (zero downtime while building)..."
"${COMPOSE_CMD[@]}" build api ai-service worker
if [[ "${SKIP_MIGRATE}" != "true" ]]; then
  docker build --target build -f infra/docker/api.Dockerfile -t smart-catering-db-tools .
fi
echo "  OK: Docker images built."

echo "[4/7] Ensuring PostgreSQL and ChromaDB are running and healthy..."
"${COMPOSE_CMD[@]}" up -d postgres chroma
pg_deadline=$((SECONDS + 60))
while true; do
  pg_cid="$("${COMPOSE_CMD[@]}" ps -q postgres)"
  pg_status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${pg_cid}")"
  if [[ "${pg_status}" == "healthy" ]]; then
    echo "  OK: PostgreSQL is healthy."
    break
  fi
  if [[ "${SECONDS}" -ge "${pg_deadline}" ]]; then
    echo "ERROR: PostgreSQL did not become healthy within 60s (status: ${pg_status})." >&2
    exit 1
  fi
  sleep 2
done

if [[ "${SKIP_MIGRATE}" == "true" ]]; then
  echo "[5/7] Skipping Prisma migration (SKIP_MIGRATE=true)."
else
  echo "[5/7] Applying pending Prisma database migrations (idempotent)..."
  VPS_DB_URL="$(read_env_value VPS_DATABASE_URL)"
  if [[ -z "${VPS_DB_URL}" ]]; then
    echo "ERROR: VPS_DATABASE_URL is empty in ${ENV_FILE}." >&2
    exit 1
  fi
  docker run --rm \
    --network smart-catering-vps_smart_catering_vps_data \
    -w /app/packages/db \
    -e DATABASE_URL="${VPS_DB_URL}" \
    smart-catering-db-tools \
    npx prisma migrate deploy
  unset VPS_DB_URL
  echo "  OK: Database migrations are up to date."
fi

echo "[6/7] Updating application containers and waiting for healthchecks (timeout: ${HEALTH_WAIT_SECONDS}s)..."
"${COMPOSE_CMD[@]}" up -d

deadline=$((SECONDS + HEALTH_WAIT_SECONDS))
while true; do
  unhealthy=0
  running_count=0
  unhealthy_cids=()
  while IFS= read -r cid; do
    [[ -z "${cid}" ]] && continue
    running_count=$((running_count + 1))
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${cid}")"
    if [[ "${status}" != "healthy" ]]; then
      unhealthy=$((unhealthy + 1))
      unhealthy_cids+=("${cid}")
    fi
  done < <("${COMPOSE_CMD[@]}" ps -q)

  if [[ "${running_count}" -gt 0 && "${unhealthy}" -eq 0 ]]; then
    echo "  OK: All ${running_count} active containers are healthy."
    break
  fi

  if [[ "${SECONDS}" -ge "${deadline}" ]]; then
    echo "ERROR: Timed out waiting for healthy containers:" >&2
    "${COMPOSE_CMD[@]}" ps >&2
    for bad_cid in "${unhealthy_cids[@]}"; do
      bad_name="$(docker inspect --format '{{.Name}}' "${bad_cid}")"
      echo "--- Recent logs for ${bad_name} ---" >&2
      docker logs --tail 30 "${bad_cid}" >&2 || true
    done
    exit 1
  fi
  sleep 3
done

API_PORT="$(read_env_value API_PORT)"
API_PORT="${API_PORT:-3001}"
curl --fail --silent --show-error "http://127.0.0.1:${API_PORT}/health" >/dev/null
echo "  OK: Loopback API http://127.0.0.1:${API_PORT}/health returned 200."
BACKEND_API_KEY_VAL="$(read_env_value BACKEND_API_KEY)"
if [[ -n "${BACKEND_API_KEY_VAL}" ]]; then
  curl --fail --silent --show-error -H "X-API-Key: ${BACKEND_API_KEY_VAL}" "http://127.0.0.1:${API_PORT}/api/v1/health" >/dev/null
  unset BACKEND_API_KEY_VAL
  echo "  OK: Loopback API http://127.0.0.1:${API_PORT}/api/v1/health returned 200 (X-API-Key verified)."
else
  unset BACKEND_API_KEY_VAL
  echo "  WARN: BACKEND_API_KEY is empty in ${ENV_FILE}; skipping /api/v1/health X-API-Key probe."
fi

echo "[7/7] Cleaning up old Docker build artifacts safely (preserving all data volumes)..."
docker container prune -f --filter "until=24h" >/dev/null || true
docker image prune -f >/dev/null || true
if ! docker builder prune -f --keep-storage "${DOCKER_BUILD_CACHE_KEEP}" >/dev/null 2>&1; then
  docker builder prune -f --filter "until=72h" >/dev/null || true
fi
docker system df

echo "Staging deployment PASSED (${PREV_SHA} -> ${NEW_SHA})."
