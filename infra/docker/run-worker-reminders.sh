#!/usr/bin/env bash
# Smart Catering — System Cron Wrapper for Node.js Reminder Worker (OPS-05 / Issue #27 & FS-09 / Issue #9)
# Runs inside the VPS host via cron/systemd timer without Redis/BullMQ.
# Uses flock to prevent overlapping runs and invokes apps/worker/dist/process-due.js inside the worker container.
# Any extra CLI flags (e.g. --reference-date YYYY-MM-DD --types H_MINUS_1 --dry-run) are forwarded to process-due.js.
# Valid flags: --reference-date, --types, --channels, --retry-failed-only, --dry-run.

set -euo pipefail

DEPLOY_DIR="${DEPLOY_DIR:-/opt/smart-catering/smart-catering}"
ENV_FILE="${ENV_FILE:-.env}"
COMPOSE_FILE="${COMPOSE_FILE:-infra/docker/compose.vps.yaml}"
LOCK_FILE="${LOCK_FILE:-/tmp/smart-catering-worker-reminders.lock}"

if [[ ! -d "${DEPLOY_DIR}" ]]; then
  echo "ERROR: DEPLOY_DIR not found: ${DEPLOY_DIR}" >&2
  exit 1
fi

cd "${DEPLOY_DIR}"

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "ERROR: ${DEPLOY_DIR}/${ENV_FILE} not found." >&2
  exit 1
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: docker command not found." >&2
  exit 1
fi

if command -v flock >/dev/null 2>&1; then
  exec 9>"${LOCK_FILE}"
  if ! flock -n 9; then
    echo "INFO: Previous reminder worker execution is still running (${LOCK_FILE}); skipping."
    exit 0
  fi
fi

COMPOSE_CMD=(docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}")
worker_cid="$("${COMPOSE_CMD[@]}" ps -q worker)"
if [[ -z "${worker_cid}" ]]; then
  echo "ERROR: Worker container is not created or running for ${COMPOSE_FILE}." >&2
  exit 1
fi

worker_status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${worker_cid}")"
if [[ "${worker_status}" != "healthy" && "${worker_status}" != "running" ]]; then
  echo "ERROR: Worker container is not healthy (status: ${worker_status})." >&2
  exit 1
fi

"${COMPOSE_CMD[@]}" exec -T worker node apps/worker/dist/process-due.js "$@"
