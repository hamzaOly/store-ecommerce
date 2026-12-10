#!/bin/bash
set -u
# Disposable end-to-end test. Needs Docker and network access for the image builds.
# Uses random throwaway secrets and two throwaway compose projects; it never touches store_dev.

cd "$(dirname "$0")/../.."
fail=0
check() {
  if [ "$2" != "$3" ]; then echo "FAIL: $1 (expected $2, got $3)"; fail=1; else echo "ok: $1"; fi
}

T="$(mktemp -d)"
P1="bkt1-$$"
P2="bkt2-$$"
BACKUP_IMG="store-bk-test/backup:$$"
MIGRATE_IMG="store-bk-test/migrate:$$"
TEMPLATE=infrastructure/production/compose.production.template.yaml
OVERLAY=infrastructure/backup/compose.backup.template.yaml

cleanup() {
  docker compose -p "$P1" -f "$TEMPLATE" -f "$OVERLAY" --profile migrate --profile backup down -v >/dev/null 2>&1
  docker compose -p "$P2" -f "$TEMPLATE" --profile migrate down -v >/dev/null 2>&1
  docker volume rm "${P1}_image-store" "${P1}_evidence-store" >/dev/null 2>&1
  docker rmi "$BACKUP_IMG" "$MIGRATE_IMG" >/dev/null 2>&1
  find "$T" -depth -delete 2>/dev/null
}
trap cleanup EXIT

mkdir -p "$T/sec" "$T/backups" "$T/uploaded"
for n in postgres_password.txt pg_migrator_password.txt pg_app_password.txt redis_health_password.txt redis_app_password.txt; do
  { head -c 24 /dev/urandom | base64 | tr -d '\n=+/'; head -c 24 /dev/urandom | base64 | tr -d '\n=+/'; } > "$T/sec/$n"
done
for n in redis_users.acl field_encryption_keys.json phone_index_keys.json otp_hash_keys.json; do echo x > "$T/sec/$n"; done
chmod -R a+rX "$T/sec"
: > "$T/env"

docker build -q -t "$BACKUP_IMG" infrastructure/backup >/dev/null || { echo "FAIL: backup image build"; exit 1; }
docker build -q -f apps/api/Dockerfile --target migrate -t "$MIGRATE_IMG" apps/api >/dev/null || { echo "FAIL: migrate image build"; exit 1; }

age_keygen() { docker run --rm --entrypoint age-keygen "$BACKUP_IMG" 2>/dev/null; }
age_keygen > "$T/id1.txt"
age_keygen > "$T/id2.txt"
sed -n 's/^# public key: //p' "$T/id1.txt" > "$T/recipients.txt"
chmod a+r "$T/id1.txt" "$T/id2.txt" "$T/recipients.txt"
chmod 777 "$T/backups" "$T/uploaded"

export POSTGRES_USER=pcadmin POSTGRES_DB=pcdb API_IMAGE=x/api:1 MIGRATE_IMAGE="$MIGRATE_IMG" BACKUP_IMAGE="$BACKUP_IMG"
export API_ENV_FILE="$T/env" SECRETS_DIR="$T/sec" BACKUP_DIR="$T/backups" AGE_RECIPIENTS_FILE="$T/recipients.txt"
dc1() { docker compose -p "$P1" -f "$TEMPLATE" -f "$OVERLAY" "$@"; }
dc2() { docker compose -p "$P2" -f "$TEMPLATE" "$@"; }

dc1 up -d --wait postgres >/dev/null 2>&1; check "source database starts" 0 $?
dc1 --profile migrate run --rm migrate >/dev/null 2>&1; check "migrations applied" 0 $?

for v in image-store evidence-store; do
  docker volume create --label "com.docker.compose.project=$P1" --label "com.docker.compose.volume=$v" "${P1}_$v" >/dev/null
done
seed() {
  docker run --rm --user 0 -v "${P1}_image-store:/i" -v "${P1}_evidence-store:/e" --entrypoint bash "$BACKUP_IMG" -c '
    mkdir -p /i/sub /e/sub
    head -c 4096 /dev/urandom > /i/sub/photo1.jpg
    head -c 2048 /dev/urandom > /e/sub/receipt1.bin
    echo PLAINTEXT-MARKER-4f9c > /e/sub/note.txt
    chown -R 1000:1000 /i /e'
}
seed

dc1 --profile backup run --rm backup > "$T/backup.log" 2>&1; check "backup finishes" 0 $?
file="$(sed -n 's/^BACKUP_FILE=//p' "$T/backup.log" | tail -n 1)"
name="$(basename "$file")"
[ -s "$T/backups/$name" ]; check "encrypted file exists" 0 $?
inb() { docker run --rm -v "$T/backups:/b" --entrypoint bash "$BACKUP_IMG" -c "$1"; }
inb "cd /b && sha256sum -c '$name.sha256'" >/dev/null 2>&1; check "checksum file matches" 0 $?
ls -A "$T/backups" | grep -q '^\.work-'; check "no staging directory is left" 1 $?
inb "grep -q PLAINTEXT-MARKER-4f9c '/b/$name'" >/dev/null 2>&1; check "archive does not hold plaintext" 1 $?

drill() {
  local identity="$1" target="$2" extra="${3:-yes}"
  docker run --rm --network "${P2}_db" --tmpfs /tmp \
    -v "$T/sec/postgres_password.txt:/run/secrets/postgres_password:ro" \
    -v "$T/backups:/backups:ro" -v "$identity:/run/age-identity:ro" \
    -e PGHOST=postgres -e PGUSER=pcadmin -e PGDATABASE=pcdb -e DRILL_TARGET_IS_DISPOSABLE="$extra" \
    --entrypoint /usr/local/bin/restore-drill.sh "$BACKUP_IMG" "$target"
}

dc2 up -d --wait postgres >/dev/null 2>&1; check "disposable target starts" 0 $?
drill "$T/id1.txt" "/backups/$name" > "$T/drill.log" 2>&1; check "restore drill passes" 0 $?
grep -q 'DRILL OK' "$T/drill.log"; check "drill reports OK" 0 $?
grep -q 'row counts differing: 0' "$T/drill.log"; check "row counts match" 0 $?
grep -q 'images: 1 files, hashes ok' "$T/drill.log"; check "photo hash checked" 0 $?
grep -q 'evidence: 2 files, hashes ok' "$T/drill.log"; check "receipt hashes checked" 0 $?

drill "$T/id2.txt" "/backups/$name" > "$T/wrong.log" 2>&1; check "wrong identity cannot decrypt" 1 $?
grep -q 'cannot decrypt the backup' "$T/wrong.log"; check "failure says it cannot decrypt" 0 $?
drill "$T/id1.txt" "/backups/$name" no >/dev/null 2>&1; check "drill refuses without the disposable flag" 1 $?

inb "cp '/b/$name' /b/corrupt.tar.age && printf '\\377\\376' | dd of=/b/corrupt.tar.age bs=1 seek=300 conv=notrunc 2>/dev/null"
drill "$T/id1.txt" /backups/corrupt.tar.age > "$T/corrupt.log" 2>&1; check "corrupted archive is refused" 1 $?
grep -q 'cannot decrypt the backup' "$T/corrupt.log"; check "corruption is reported as a decrypt failure" 0 $?

docker run --rm --tmpfs /tmp -v "$T/backups:/backups" -v "$T/id1.txt:/run/age-identity:ro" -v "$T/recipients.txt:/run/age-recipients:ro" --entrypoint bash "$BACKUP_IMG" -c '
  set -e
  d=$(mktemp -d /tmp/t.XXXXXX)
  age -d -i /run/age-identity /backups/'"$name"' | tar -x -C "$d"
  printf "\377\376" | dd of="$d/images.tar" bs=1 seek=1100 conv=notrunc 2>/dev/null
  tar -C "$d" -cf - db.dump images.tar evidence.tar counts.tsv images.files.sha256 evidence.files.sha256 MANIFEST.sha256 | age -R /run/age-recipients -o /backups/tampered.tar.age' >/dev/null 2>&1
drill "$T/id1.txt" /backups/tampered.tar.age > "$T/tampered.log" 2>&1; check "tampered contents fail the manifest" 1 $?
grep -q 'manifest check failed' "$T/tampered.log"; check "failure names the manifest" 0 $?

bad_run() {
  docker run --rm -v "$T/backups:/backups" -v "$T/sec/pg_migrator_password.txt:/run/secrets/pg_migrator_password:ro" \
    -v "$1:/run/age-recipients:ro" -e PGDATABASE=pcdb "$BACKUP_IMG" >/dev/null 2>&1
}
: > "$T/empty.txt"; chmod a+r "$T/empty.txt"
bad_run "$T/empty.txt"; check "empty recipients file is refused" 2 $?
chmod a+r "$T/id1.txt"
bad_run "$T/id1.txt"; check "private key as recipient is refused" 2 $?
cat "$T/recipients.txt" "$T/id1.txt" > "$T/mixed.txt"; chmod a+r "$T/mixed.txt"
bad_run "$T/mixed.txt"; check "public key mixed with a private key is refused" 2 $?

export COMPOSE_PROJECT_NAME="$P1"
before="$(ls "$T/backups"/store-pcdb-*.tar.age | wc -l)"
unset BACKUP_UPLOAD_COMMAND
sh infrastructure/backup/run-backup.sh >"$T/run1.log" 2>&1; check "run-backup without an upload command exits 0" 0 $?
grep -q 'WARNING: BACKUP_UPLOAD_COMMAND is not set' "$T/run1.log"; check "it warns that the backup is local only" 0 $?
BACKUP_UPLOAD_COMMAND='touch "'"$T"'/uploaded/$(basename "$BACKUP_FILE")"' sh infrastructure/backup/run-backup.sh >"$T/run2.log" 2>&1; check "run-backup with an upload command exits 0" 0 $?
[ "$(ls "$T/uploaded" | grep -c '^store-pcdb-.*\.tar\.age$')" = 1 ]; check "the upload command received the file name" 0 $?
BACKUP_UPLOAD_COMMAND=false sh infrastructure/backup/run-backup.sh >"$T/run3.log" 2>&1; check "a failing upload command exits 5" 5 $?
SECRETS_DIR="$T/nosecrets" sh infrastructure/backup/run-backup.sh >"$T/run4.log" 2>&1; check "run-backup exits 1 when the backup cannot run" 1 $?
grep -q 'FAIL: backup did not finish' "$T/run4.log"; check "it says the backup did not finish" 0 $?

KEEP_LAST=2 docker compose -p "$P1" -f "$TEMPLATE" -f "$OVERLAY" --profile backup run --rm -e KEEP_LAST=2 backup >/dev/null 2>&1
check "retention keeps the newest two" 2 "$(ls "$T/backups"/store-pcdb-*.tar.age | wc -l)"
check "retention removed the checksum files too" 2 "$(ls "$T/backups"/store-pcdb-*.tar.age.sha256 | wc -l)"
[ "$before" -ge 1 ]; check "backups existed before retention" 0 $?

exit $fail
