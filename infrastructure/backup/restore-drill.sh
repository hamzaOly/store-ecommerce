#!/bin/bash
set -euo pipefail
umask 077

BACKUP_FILE="${1:?usage: restore-drill.sh <backup file>}"
IDENTITY="${AGE_IDENTITY_FILE:-/run/age-identity}"
PGHOST="${PGHOST:-postgres}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:?PGUSER (a superuser of the disposable database) is required}"
PGDATABASE="${PGDATABASE:?PGDATABASE is required}"
PASSWORD_FILE="${PGPASSWORD_FILE:-/run/secrets/postgres_password}"
export PGHOST PGPORT PGUSER PGDATABASE

say() { printf '%s\n' "$*"; }
die() { say "FAIL: $*" >&2; exit 1; }

[ "${DRILL_TARGET_IS_DISPOSABLE:-}" = "yes" ] || die "set DRILL_TARGET_IS_DISPOSABLE=yes; the target database is dropped and rewritten"
[ -s "$BACKUP_FILE" ] || die "backup file is missing"
[ -s "$IDENTITY" ] || die "identity file is missing"
PGPASSWORD="$(cat "$PASSWORD_FILE")"
export PGPASSWORD

work="$(mktemp -d /tmp/drill.XXXXXX)"
cleanup() {
  find "$work" -type f -delete 2>/dev/null || true
  find "$work" -depth -type d -empty -delete 2>/dev/null || true
}
trap cleanup EXIT

say "decrypt: $(basename "$BACKUP_FILE")"
age -d -i "$IDENTITY" -o "$work/archive.tar" "$BACKUP_FILE" || die "cannot decrypt the backup"
tar -x -C "$work" -f "$work/archive.tar" || die "decrypted archive cannot be read"
rm -f "$work/archive.tar"

(cd "$work" && sha256sum -c MANIFEST.sha256 > /dev/null) || die "manifest check failed"
say "manifest: ok"

psql -X -v ON_ERROR_STOP=1 -c 'DROP SCHEMA IF EXISTS app CASCADE' > /dev/null
pg_restore --exit-on-error --no-password -d "$PGDATABASE" "$work/db.dump"
say "restore: ok"

query="$(psql -X -At -c "SELECT coalesce(string_agg(format('SELECT %L AS t, count(*) AS n FROM app.%I', tablename, tablename), ' UNION ALL ' ORDER BY tablename), '') FROM pg_tables WHERE schemaname = 'app'")"
if [ -n "$query" ]; then
  psql -X -At -F "$(printf '\t')" -c "$query" | sort > "$work/counts.after"
else
  : > "$work/counts.after"
fi
tables="$(wc -l < "$work/counts.tsv")"
[ "$tables" -eq "$(wc -l < "$work/counts.after")" ] || die "table count differs: backup $tables, restored $(wc -l < "$work/counts.after")"
differ="$(diff "$work/counts.tsv" "$work/counts.after" | grep -c '^>' || true)"
say "tables: $tables, row counts differing: $differ"
if [ "$differ" -gt 0 ]; then
  say "WARN: counts were taken right after the dump; rows written in between can differ"
fi

check_files() {
  local tarball="$1" list="$2" label="$3"
  local dir="$work/$label"
  mkdir "$dir"
  tar -x -C "$dir" -f "$work/$tarball"
  (cd "$dir" && sha256sum -c "$work/$list" > /dev/null) || die "$label files differ from the manifest"
  local count
  count="$(wc -l < "$work/$list")"
  say "$label: $count files, hashes ok"
  local first
  first="$(head -n 1 "$work/$list" | sed 's/^[0-9a-f]*  //')"
  if [ -n "$first" ]; then
    head -c 16 "$dir/$first" > /dev/null || die "$label sample file cannot be read"
    say "$label: sample file opened"
  fi
}
check_files images.tar images.files.sha256 images
check_files evidence.tar evidence.files.sha256 evidence

say "DRILL OK"
