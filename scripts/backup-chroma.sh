#!/usr/bin/env bash
# Smart Catering — ChromaDB Persistent Volume Backup & Restore Script (OPS-05 / Issue #27)
# Archives the ChromaDB Docker volume using a pinned Alpine-based image already used in compose.vps.yaml.
# Never prints .env secrets and never deletes the active ChromaDB volume unless --confirm-restore is passed.

set -euo pipefail

ENV_FILE="${ENV_FILE:-.env}"
COMPOSE_FILE="${COMPOSE_FILE:-infra/docker/compose.vps.yaml}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/smart-catering/chroma}"
RETENTION_DAYS="${RETENTION_DAYS:-7}"
DEFAULT_CHROMA_VOLUME="${CHROMA_VOLUME_NAME:-smart-catering-vps_smart_catering_vps_chroma_data}"
ARCHIVE_IMAGE="${CHROMA_BACKUP_IMAGE:-postgres:17.11-alpine3.23@sha256:05aa77262db9277fde6374bb2f901c9604b8a9373029e1a7993440c6aae48736}"

MODE="backup"
RESTORE_FILE=""
TARGET_VOLUME=""
CONFIRM_RESTORE="false"
DROP_TARGET_AFTER="false"
NO_STOP="false"

usage() {
  cat <<'EOF'
Usage:
  bash scripts/backup-chroma.sh
  bash scripts/backup-chroma.sh --restore <archive.tar.gz> --target-volume <scratch_volume> [--drop-target-after]
  bash scripts/backup-chroma.sh --restore <archive.tar.gz> --confirm-restore

Environment overrides:
  ENV_FILE              Path to VPS .env file (default: .env)
  COMPOSE_FILE          Path to Compose file (default: infra/docker/compose.vps.yaml)
  BACKUP_DIR            Output backup directory (default: /var/backups/smart-catering/chroma)
  RETENTION_DAYS        Number of days to retain backups >= 1 (default: 7)
  CHROMA_VOLUME_NAME    Fallback Docker volume name if chroma container is stopped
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
    --target-volume)
      [[ $# -ge 2 ]] || { echo "ERROR: --target-volume requires a Docker volume name." >&2; exit 1; }
      TARGET_VOLUME="$2"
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
    --no-stop)
      NO_STOP="true"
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

for bin in docker tar; do
  if ! command -v "${bin}" >/dev/null 2>&1; then
    echo "ERROR: Required command '${bin}' is not installed." >&2
    exit 1
  fi
done

if [[ ! -f "${ENV_FILE}" ]]; then
  echo "ERROR: ${ENV_FILE} not found. Provision .env before running Chroma backup/restore." >&2
  exit 1
fi

COMPOSE_CMD=(docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}")

resolve_active_chroma_volume() {
  local cid mount_name
  cid="$("${COMPOSE_CMD[@]}" ps -q chroma 2>/dev/null || true)"
  if [[ -n "${cid}" ]]; then
    mount_name="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data"}}{{.Name}}{{end}}{{end}}' "${cid}" 2>/dev/null || true)"
    if [[ -n "${mount_name}" ]]; then
      echo "${mount_name}"
      return 0
    fi
  fi
  echo "${DEFAULT_CHROMA_VOLUME}"
}

ACTIVE_VOLUME="$(resolve_active_chroma_volume)"

if [[ "${MODE}" == "backup" ]]; then
  if ! docker volume inspect "${ACTIVE_VOLUME}" >/dev/null 2>&1; then
    echo "ERROR: ChromaDB Docker volume '${ACTIVE_VOLUME}' does not exist." >&2
    exit 1
  fi

  mkdir -p "${BACKUP_DIR}"
  umask 077

  timestamp="$(date -u +%Y%m%d_%H%M%S)"
  archive_name="backup_chroma_${timestamp}.tar.gz"
  tmp_name=".tmp_${archive_name}.$$"
  archive_path="${BACKUP_DIR}/${archive_name}"
  tmp_path="${BACKUP_DIR}/${tmp_name}"
  cleanup_tmp() { rm -f "${tmp_path}"; }
  trap cleanup_tmp EXIT

  echo "[1/3] Archiving ChromaDB volume '${ACTIVE_VOLUME}'..."
  docker run --rm \
    -v "${ACTIVE_VOLUME}:/source:ro" \
    -v "${BACKUP_DIR}:/backup" \
    "${ARCHIVE_IMAGE}" \
    tar -czf "/backup/${tmp_name}" -C /source .

  echo "[2/3] Verifying tar.gz archive integrity..."
  if [[ ! -s "${tmp_path}" ]]; then
    echo "ERROR: Generated ChromaDB archive is empty." >&2
    exit 1
  fi
  tar -tzf "${tmp_path}" >/dev/null
  mv "${tmp_path}" "${archive_path}"
  chmod 600 "${archive_path}"
  trap - EXIT

  if command -v sha256sum >/dev/null 2>&1; then
    (cd "${BACKUP_DIR}" && sha256sum "${archive_name}" > "${archive_name}.sha256")
    chmod 600 "${archive_path}.sha256"
  fi

  echo "[3/3] Pruning ChromaDB backups older than ${RETENTION_DAYS} days..."
  find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'backup_chroma_*.tar.gz' -mtime +"${RETENTION_DAYS}" -delete
  find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'backup_chroma_*.tar.gz.sha256' -mtime +"${RETENTION_DAYS}" -delete

  archive_bytes="$(wc -c < "${archive_path}" | tr -d '[:space:]')"
  echo "ChromaDB backup PASSED: ${archive_path} (${archive_bytes} bytes)"
  exit 0
fi

# Restore mode
if [[ ! -f "${RESTORE_FILE}" ]]; then
  echo "ERROR: ChromaDB archive not found: ${RESTORE_FILE}" >&2
  exit 1
fi

tar -tzf "${RESTORE_FILE}" >/dev/null
if [[ -f "${RESTORE_FILE}.sha256" ]] && command -v sha256sum >/dev/null 2>&1; then
  archive_dir="$(dirname "${RESTORE_FILE}")"
  archive_base="$(basename "${RESTORE_FILE}")"
  (cd "${archive_dir}" && sha256sum -c "${archive_base}.sha256" >/dev/null)
  echo "  OK: SHA-256 checksum verified."
fi

if [[ -n "${TARGET_VOLUME}" ]]; then
  if [[ ! "${TARGET_VOLUME}" =~ ^[A-Za-z0-9][A-Za-z0-9_.-]*$ ]]; then
    echo "ERROR: Invalid --target-volume name: ${TARGET_VOLUME}" >&2
    exit 1
  fi
  if [[ "${TARGET_VOLUME}" == "${ACTIVE_VOLUME}" && "${CONFIRM_RESTORE}" != "true" ]]; then
    echo "ERROR: Restoring into active volume '${ACTIVE_VOLUME}' requires --confirm-restore." >&2
    exit 1
  fi
  restore_volume="${TARGET_VOLUME}"
else
  if [[ "${CONFIRM_RESTORE}" != "true" ]]; then
    echo "ERROR: Restoring into '${ACTIVE_VOLUME}' overwrites existing vectors. Pass --confirm-restore or test safely with --target-volume <scratch_volume>." >&2
    exit 1
  fi
  restore_volume="${ACTIVE_VOLUME}"
fi

ABS_ARCHIVE_DIR="$(cd "$(dirname "${RESTORE_FILE}")" && pwd)"
ARCHIVE_BASENAME="$(basename "${RESTORE_FILE}")"

created_scratch="false"
if [[ "${restore_volume}" != "${ACTIVE_VOLUME}" ]]; then
  docker volume create "${restore_volume}" >/dev/null
  created_scratch="true"
elif [[ "${NO_STOP}" != "true" ]]; then
  echo "[1/3] Stopping ChromaDB container cleanly before volume restore..."
  "${COMPOSE_CMD[@]}" stop chroma >/dev/null || true
fi

echo "[2/3] Extracting archive into Docker volume '${restore_volume}'..."
docker run --rm \
  -v "${restore_volume}:/target" \
  -v "${ABS_ARCHIVE_DIR}:/backup:ro" \
  "${ARCHIVE_IMAGE}" \
  sh -c 'find /target -mindepth 1 -maxdepth 1 -exec rm -rf {} + && tar -xzf "/backup/$1" -C /target' \
  -- "${ARCHIVE_BASENAME}"

restored_entries="$(docker run --rm -v "${restore_volume}:/target:ro" "${ARCHIVE_IMAGE}" sh -c 'find /target -mindepth 1 | wc -l' | tr -d '[:space:]')"

if [[ "${restore_volume}" == "${ACTIVE_VOLUME}" && "${NO_STOP}" != "true" ]]; then
  echo "[3/3] Restarting ChromaDB and waiting for healthy status..."
  "${COMPOSE_CMD[@]}" up -d chroma >/dev/null
  deadline=$((SECONDS + 60))
  while true; do
    cid="$("${COMPOSE_CMD[@]}" ps -q chroma)"
    status="$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${cid}")"
    if [[ "${status}" == "healthy" ]]; then
      break
    fi
    if [[ "${SECONDS}" -ge "${deadline}" ]]; then
      echo "ERROR: ChromaDB did not become healthy within 60s after restore (status: ${status})." >&2
      exit 1
    fi
    sleep 2
  done
  echo "ChromaDB restore PASSED (${restored_entries} entries restored, container healthy)."
  exit 0
fi

if [[ "${DROP_TARGET_AFTER}" == "true" && "${created_scratch}" == "true" ]]; then
  docker volume rm "${restore_volume}" >/dev/null
  echo "ChromaDB restore verification PASSED (${restored_entries} entries verified, scratch volume '${restore_volume}' cleaned up)."
else
  echo "ChromaDB restore PASSED (${restored_entries} entries in volume '${restore_volume}')."
fi
