#!/usr/bin/env bash
# Smart Catering — PostgreSQL Non-Locking Backup & Restore Script (OPS-05 / Issue #27)
# Uses pg_dump MVCC snapshots inside the running `postgres` Compose container.
# Never prints .env secrets, POSTGRES_PASSWORD, or VPS_DATABASE_URL.

set -euo pipefail

ENV_FILE="${ENV_FILE:-.env}"
COMPOSE_FILE="${COMPOSE_FILE:-infra/docker/compose.vps.yaml}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/smart-catering/postgres}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"

MODE="backup"
RESTORE_FILE=""
TARGET_DB=""
CONFIRM_RESTORE="false"
DROP_TARGET_AFTER="false"

usage() {
  cat <<'EOF'
Usage:
  bash scripts/backup-db.sh
  bash scripts/backup-db.sh --restore <archive.sql.gz> --target-db <scratch_db> [--drop-target-after]
  bash scripts/backup-db.sh --restore <archive.sql.gz> --confirm-restore

Environment overrides:
  ENV_FILE          Path to VPS .env file (default: .env)
  COMPOSE_FILE      Path to Compose file (default: infra/docker/compose.vps.yaml)
  BACKUP_DIR        Output backup directory (default: /var/backups/smart-catering/postgres)
  RETENTION_DAYS    Number of days to retain backups >= 1 (default: 7)
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --restore)
      [[ $# -ge 2 ]] || { echo "ERROR: --restore requires a file path." >&2; exit 1; }
      MODE="restore"
      RESTORE_FILE="$2"
      shift 2
      ;;
    --target-db)
      [[ $# -ge 2 ]] || { echo "ERROR: --target-db requires a database name." >&2; exit 1; }
      TARGET_DB="$2"
      shift 2
      ;;
    --confirm-restore)
      CONFIRM_RESTORE="true"
      shift
      ;;
    --drop-target-after)
      DROP_TARGET_AFTER="true"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "ERROR: Unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [[ ! "${RETENTION_DAYS}" =~ ^[0-9]+$ ]] || [[ "${RETENTION_DAYS}" -lt 1 ]]; then
  echo "ERROR: RETENTION_DAYS must be a positive integer >= 1 (got: ${RETENTION_DAYS})." >&2
  exit 1
fi

for bin in docker gzip mktemp; do
  if ! command -v "${bin}" >/dev/null 2>&1; then
    echo "ERROR: Required command '${bin}' is not installed." >&2
    exit 1
  fi
done

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "ERROR: ${ENV_FILE} not found. Provision .env before running backup/restore." >&2
  exit 1
fi

read_env_value() {
  local key="$1"
  grep -E "^${key}=" "${ENV_FILE}" \
    | tail -n 1 \
    | cut -d '=' -f 2- \
    | tr -d '\r' \
    | sed -E "s/^['\"]|['\"]$//g" || true
}

POSTGRES_USER="$(read_env_value POSTGRES_USER)"
POSTGRES_USER="${POSTGRES_USER:-smartcatering}"
POSTGRES_DB="$(read_env_value POSTGRES_DB)"
POSTGRES_DB="${POSTGRES_DB:-smart_catering}"

COMPOSE_CMD=(docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}")

pg_cid="$("${COMPOSE_CMD[@]}" ps -q postgres)"
if [[ -z "${pg_cid}" ]]; then
  echo "ERROR: PostgreSQL container is not created or running for ${COMPOSE_FILE}." >&2
  exit 1
fi

pg_status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${pg_cid}")"
if [[ "${pg_status}" != "healthy" && "${pg_status}" != "running" ]]; then
  echo "ERROR: PostgreSQL container is not ready (status: ${pg_status})." >&2
  exit 1
fi

if [[ "${MODE}" == "backup" ]]; then
  mkdir -p "${BACKUP_DIR}"
  umask 077

  timestamp="$(date -u +%Y%m%d_%H%M%S)"
  archive_name="backup_smartcatering_${timestamp}.sql.gz"
  archive_path="${BACKUP_DIR}/${archive_name}"
  tmp_file="$(mktemp "${BACKUP_DIR}/.tmp_${archive_name}.XXXXXX")"
  cleanup_tmp() { rm -f "${tmp_file}"; }
  trap cleanup_tmp EXIT

  echo "[1/3] Running non-locking pg_dump for database '${POSTGRES_DB}'..."
  "${COMPOSE_CMD[@]}" exec -T postgres \
    pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" --clean --if-exists --no-owner --no-privileges --format=plain \
    | gzip -c > "${tmp_file}"

  echo "[2/3] Verifying archive integrity..."
  if [[ ! -s "${tmp_file}" ]]; then
    echo "ERROR: Generated PostgreSQL backup archive is empty." >&2
    exit 1
  fi
  gzip -t "${tmp_file}"
  mv "${tmp_file}" "${archive_path}"
  chmod 600 "${archive_path}"
  trap - EXIT

  if command -v sha256sum >/dev/null 2>&1; then
    (cd "${BACKUP_DIR}" && sha256sum "${archive_name}" > "${archive_name}.sha256")
    chmod 600 "${archive_path}.sha256"
  fi

  echo "[3/3] Pruning backups older than ${RETENTION_DAYS} days..."
  find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'backup_smartcatering_*.sql.gz' -mtime +"${RETENTION_DAYS}" -delete
  find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'backup_smartcatering_*.sql.gz.sha256' -mtime +"${RETENTION_DAYS}" -delete

  archive_bytes="$(wc -c < "${archive_path}" | tr -d '[:space:]')"
  echo "PostgreSQL backup PASSED: ${archive_path} (${archive_bytes} bytes)"
  exit 0
fi

# Restore mode
if [[ ! -f "${RESTORE_FILE}" ]]; then
  echo "ERROR: Backup archive not found: ${RESTORE_FILE}" >&2
  exit 1
fi

gzip -t "${RESTORE_FILE}"
if [[ -f "${RESTORE_FILE}.sha256" ]] && command -v sha256sum >/dev/null 2>&1; then
  archive_dir="$(dirname "${RESTORE_FILE}")"
  archive_base="$(basename "${RESTORE_FILE}")"
  (cd "${archive_dir}" && sha256sum -c "${archive_base}.sha256" >/dev/null)
  echo "  OK: SHA-256 checksum verified."
fi

if [[ -n "${TARGET_DB}" ]]; then
  if [[ ! "${TARGET_DB}" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || [[ "${TARGET_DB}" == "postgres" || "${TARGET_DB}" == "template0" || "${TARGET_DB}" == "template1" ]]; then
    echo "ERROR: Invalid --target-db identifier: ${TARGET_DB}" >&2
    exit 1
  fi
  if [[ "${TARGET_DB}" == "${POSTGRES_DB}" && "${CONFIRM_RESTORE}" != "true" ]]; then
    echo "ERROR: Restoring into active database '${POSTGRES_DB}' requires --confirm-restore." >&2
    exit 1
  fi
  restore_db="${TARGET_DB}"
else
  if [[ "${CONFIRM_RESTORE}" != "true" ]]; then
    echo "ERROR: Restoring into '${POSTGRES_DB}' is destructive. Pass --confirm-restore or test safely with --target-db <scratch_db>." >&2
    exit 1
  fi
  restore_db="${POSTGRES_DB}"
fi

if [[ "${restore_db}" != "${POSTGRES_DB}" ]]; then
  echo "[1/3] Preparing isolated restore database '${restore_db}'..."
  "${COMPOSE_CMD[@]}" exec -T postgres psql -U "${POSTGRES_USER}" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS \"${restore_db}\";" \
    -c "CREATE DATABASE \"${restore_db}\" OWNER \"${POSTGRES_USER}\";" >/dev/null
fi

echo "[2/3] Restoring archive into '${restore_db}'..."
gzip -dc "${RESTORE_FILE}" \
  | "${COMPOSE_CMD[@]}" exec -T postgres psql -U "${POSTGRES_USER}" -d "${restore_db}" -v ON_ERROR_STOP=1 >/dev/null

echo "[3/3] Verifying restored tables..."
table_count="$("${COMPOSE_CMD[@]}" exec -T postgres psql -U "${POSTGRES_USER}" -d "${restore_db}" -tAc \
  "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public';" | tr -d '[:space:]')"
if [[ ! "${table_count}" =~ ^[0-9]+$ ]] || [[ "${table_count}" -lt 1 ]]; then
  echo "ERROR: Restored database '${restore_db}' has 0 public tables." >&2
  exit 1
fi

if [[ "${DROP_TARGET_AFTER}" == "true" && "${restore_db}" != "${POSTGRES_DB}" ]]; then
  "${COMPOSE_CMD[@]}" exec -T postgres psql -U "${POSTGRES_USER}" -d postgres -v ON_ERROR_STOP=1 \
    -c "DROP DATABASE IF EXISTS \"${restore_db}\";" >/dev/null
  echo "PostgreSQL restore verification PASSED (${table_count} tables verified, scratch DB '${restore_db}' cleaned up)."
else
  echo "PostgreSQL restore PASSED (${table_count} tables verified in '${restore_db}')."
fi
