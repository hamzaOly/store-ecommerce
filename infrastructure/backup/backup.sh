#!/bin/bash
set -euo pipefail
umask 077

PGHOST="${PGHOST:-postgres}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-store_migrator}"
PGDATABASE="${PGDATABASE:?PGDATABASE is required}"
PASSWORD_FILE="${PGPASSWORD_FILE:-/run/secrets/pg_migrator_password}"
RECIPIENTS="${AGE_RECIPIENTS_FILE:-/run/age-recipients}"
BACKUP_DIR="${BACKUP_DIR:-/backups}"
IMAGES_DIR="${IMAGES_DIR:-/data/images}"
EVIDENCE_DIR="${EVIDENCE_DIR:-/data/evidence}"
KEEP_LAST="${KEEP_LAST:-0}"
export PGHOST PGPORT PGUSER PGDATABASE

say() { printf '%s\n' "$*"; }
die() { say "FAIL: $*" >&2; exit "${2:-1}"; }

[ -s "$RECIPIENTS" ] || die "recipients file is missing or empty" 2
if grep -q 'AGE-SECRET-KEY' "$RECIPIENTS"; then
  die "recipients file holds a private key; give public keys only" 2
fi
grep -Eq '^age1[0-9a-z]+$' "$RECIPIENTS" || die "recipients file has no age public key" 2
case "$KEEP_LAST" in ''|*[!0-9]*) die "KEEP_LAST must be a whole number" 2 ;; esac
[ -d "$BACKUP_DIR" ] && [ -w "$BACKUP_DIR" ] || die "backup directory is missing or not writable" 2
[ -s "$PASSWORD_FILE" ] || die "database password file is missing" 2
PGPASSWORD="$(cat "$PASSWORD_FILE")"
export PGPASSWORD

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
name="store-${PGDATABASE}-${stamp}.tar.age"
work="$BACKUP_DIR/.work-${stamp}-$$"
mkdir -m 700 "$work"
cleanup() {
  find "$work" -type f -delete 2>/dev/null || true
  rmdir "$work" 2>/dev/null || true
}
trap cleanup EXIT

say "dump: $PGDATABASE on $PGHOST"
pg_dump -Fc --no-password -f "$work/db.dump"

query="$(psql -X -At -c "SELECT coalesce(string_agg(format('SELECT %L AS t, count(*) AS n FROM app.%I', tablename, tablename), ' UNION ALL ' ORDER BY tablename), '') FROM pg_tables WHERE schemaname = 'app'")"
if [ -n "$query" ]; then
  psql -X -At -F "$(printf '\t')" -c "$query" | sort > "$work/counts.tsv"
else
  : > "$work/counts.tsv"
fi

archive_dir() {
  local dir="$1" out="$2" list="$3"
  if [ -d "$dir" ]; then
    tar -C "$dir" -cf "$work/$out" .
    (cd "$dir" && find . -type f -exec sha256sum {} +) | sort -k2 > "$work/$list"
  else
    tar -cf "$work/$out" -T /dev/null
    : > "$work/$list"
  fi
}
archive_dir "$IMAGES_DIR" images.tar images.files.sha256
archive_dir "$EVIDENCE_DIR" evidence.tar evidence.files.sha256

(cd "$work" && sha256sum db.dump images.tar evidence.tar counts.tsv images.files.sha256 evidence.files.sha256 > MANIFEST.sha256)

say "encrypt: $name"
tar -C "$work" -cf - db.dump images.tar evidence.tar counts.tsv images.files.sha256 evidence.files.sha256 MANIFEST.sha256 \
  | age -R "$RECIPIENTS" -o "$BACKUP_DIR/$name.partial"
[ -s "$BACKUP_DIR/$name.partial" ] || die "encrypted file is empty"
mv "$BACKUP_DIR/$name.partial" "$BACKUP_DIR/$name"
(cd "$BACKUP_DIR" && sha256sum "$name" > "$name.sha256")

if [ "$KEEP_LAST" -gt 0 ]; then
  (cd "$BACKUP_DIR" && ls -1 "store-${PGDATABASE}-"*.tar.age | sort | head -n "-$KEEP_LAST") | while read -r old; do
    rm -f "$BACKUP_DIR/$old" "$BACKUP_DIR/$old.sha256"
    say "retention: removed $old"
  done
fi

say "tables counted: $(wc -l < "$work/counts.tsv")"
say "BACKUP_FILE=$BACKUP_DIR/$name"
