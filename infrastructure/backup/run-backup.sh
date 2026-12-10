#!/bin/sh
set -eu

root="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$root"

: "${BACKUP_DIR:?BACKUP_DIR is required}"
template="${COMPOSE_TEMPLATE:-infrastructure/production/compose.production.template.yaml}"
overlay="${COMPOSE_BACKUP_OVERLAY:-infrastructure/backup/compose.backup.template.yaml}"
log="$(mktemp)"
trap 'rm -f "$log"' EXIT

if docker compose -f "$template" -f "$overlay" --profile backup run --rm backup > "$log" 2>&1; then
  cat "$log"
else
  cat "$log" >&2
  echo "FAIL: backup did not finish" >&2
  exit 1
fi

file="$(sed -n 's/^BACKUP_FILE=//p' "$log" | tail -n 1)"
[ -n "$file" ] || { echo "FAIL: no backup file reported" >&2; exit 1; }
host_file="$BACKUP_DIR/$(basename "$file")"
[ -s "$host_file" ] || { echo "FAIL: backup file not found on the host" >&2; exit 1; }

if [ -z "${BACKUP_UPLOAD_COMMAND:-}" ]; then
  echo "WARNING: BACKUP_UPLOAD_COMMAND is not set; the backup is only on this host: $host_file" >&2
  exit 0
fi
export BACKUP_FILE="$host_file"
if ! sh -c "$BACKUP_UPLOAD_COMMAND"; then
  echo "FAIL: upload command failed; the backup is still on this host: $host_file" >&2
  exit 5
fi
echo "upload: done"
