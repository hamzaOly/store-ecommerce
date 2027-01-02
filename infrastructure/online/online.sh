#!/usr/bin/env bash
set -euo pipefail
umask 077

usage() {
  cat >&2 <<'TXT'
A private test copy of the store on this computer, published through Cloudflare Tunnel.

  online.sh setup      create settings, secrets and the site password (asks for the two addresses)
  online.sh build      build the three images from this folder
  online.sh copy-data  fill the empty copy with the products, photos and staff of the local store
  online.sh token      save the Cloudflare tunnel token (typed hidden)
  online.sh start      start; the tunnel starts only when a token is saved
  online.sh stop       stop; data is kept
  online.sh status     show what runs
  online.sh password   show the site user name and password
  online.sh new-password  replace the site password (the old one stops working)
  online.sh codes      show the last phone sign-in codes
  online.sh backup     save the database and the photos
  online.sh update     after git pull: back up, build and start the new version

Private files: ${STORE_ONLINE_DIR:-$HOME/.store-online}. Guide: docs/setup/online-from-home.md
TXT
  exit 2
}

here="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$here/../.." && pwd)"
dir="${STORE_ONLINE_DIR:-$HOME/.store-online}"
project="${STORE_ONLINE_PROJECT:-store-online}"
source_dir="${STORE_SOURCE_DIR:-$HOME/ecommerce-global}"
settings="$dir/online.env"
secrets="$dir/secrets"
caddy="$(sed -n 's/^FROM \(docker.io\/library\/caddy:[^ ]*\)$/\1/p' "$here/web.Dockerfile")"

die() { echo "STOP: $*" >&2; exit 1; }
value() { sed -n "s/^$1=//p" "$2" | tail -n 1; }

load() {
  [ -f "$settings" ] || die "run '$0 setup' first"
  STORE_DOMAIN="$(value STORE_DOMAIN "$settings")"
  STAFF_DOMAIN="$(value STAFF_DOMAIN "$settings")"
  GOOGLE_CLIENT_ID="$(value GOOGLE_CLIENT_ID "$settings")"
  PAYPAL_CLIENT_ID="$(value PAYPAL_CLIENT_ID "$settings")"
  tag="$(cat "$dir/image-tag" 2>/dev/null || echo none)"
  export STORE_DOMAIN STAFF_DOMAIN GOOGLE_CLIENT_ID PAYPAL_CLIENT_ID
  export STORE_URL="${STORE_URL:-https://$STORE_DOMAIN}" STAFF_URL="${STAFF_URL:-https://$STAFF_DOMAIN}"
  export API_IMAGE="store-online/api:$tag" MIGRATE_IMAGE="store-online/migrate:$tag" WEB_IMAGE="store-online/web:$tag"
  export POSTGRES_USER=store_admin POSTGRES_DB=store_online SECRETS_DIR="$secrets" API_ENV_FILE="$here/api.env"
}

dc() {
  docker compose -p "$project" --env-file /dev/null \
    -f "$repo/infrastructure/production/compose.production.template.yaml" -f "$here/compose.online-home.yaml" "$@"
}
source_dc() { (cd "$source_dir" && docker compose "$@"); }
as_admin() { dc exec -T postgres sh -c "PGPASSWORD=\"\$(cat /run/secrets/postgres_password)\" $1"; }
built() { [ "$tag" != none ] || die "run '$0 build' first"; }

new_password() {
  local password hash
  [ -n "$caddy" ] || die "no Caddy image found in web.Dockerfile"
  password="$(python3 -I -c 'import secrets; print(secrets.token_urlsafe(18))')"
  hash="$(printf '%s\n' "$password" | docker run --rm -i --network none "$caddy" caddy hash-password --algorithm bcrypt --bcrypt-cost 11)"
  case "$hash" in \$2*) ;; *) die "the password hash was not created" ;; esac
  [ -d "$secrets" ] || mkdir -m 700 "$dir" "$secrets"
  printf 'user: guest\npassword: %s\n' "$password" > "$dir/site-password.txt"
  (umask 022; printf 'basic_auth bcrypt "Private test site" {\n\tguest %s\n}\n' "$hash" > "$secrets/guard.caddy")
}

setup() {
  [ ! -e "$dir" ] || die "$dir already exists; nothing changed"
  local from="$source_dir/.secrets" store staff name
  for name in field_encryption_keys.json phone_index_keys.json otp_hash_keys.json paypal_client_secret.txt; do
    [ -f "$from/$name" ] || die "$from/$name is missing; set up the local store first"
  done
  read -rp 'Store address (for example shop.example.com): ' store
  read -rp 'Staff address (for example staff.example.com): ' staff
  for name in "$store" "$staff"; do
    [[ "$name" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]] || die "'$name' is not a plain address: small letters, no https://, no /"
  done
  [ "$store" != "$staff" ] || die "the two addresses must be different"
  new_password
  python3 -I - "$secrets" <<'PY'
import hashlib, os, secrets, sys
def put(name, value):
    path = os.path.join(sys.argv[1], name)
    with open(path, 'x') as f:
        f.write(value + '\n')
    os.chmod(path, 0o644)
made = {n: secrets.token_urlsafe(32) for n in ('postgres_password', 'pg_migrator_password', 'pg_app_password', 'redis_app_password', 'redis_health_password')}
for name, value in made.items():
    put(name + '.txt', value)
sha = lambda n: hashlib.sha256(made[n].encode()).hexdigest()
put('redis_users.acl', 'user default off\n'
    f"user store_app on #{sha('redis_app_password')} ~store:* &* +@all -@dangerous -@admin\n"
    f"user healthcheck on #{sha('redis_health_password')} resetkeys resetchannels -@all +ping")
PY
  for name in field_encryption_keys.json phone_index_keys.json otp_hash_keys.json paypal_client_secret.txt; do
    install -m 644 "$from/$name" "$secrets/$name"
  done
  (umask 022; : > "$secrets/tunnel_token.txt")
  {
    echo "STORE_DOMAIN=$store"
    echo "STAFF_DOMAIN=$staff"
    echo "GOOGLE_CLIENT_ID=$(value GOOGLE_CLIENT_ID "$source_dir/.env")"
    echo "PAYPAL_CLIENT_ID=$(value PAYPAL_CLIENT_ID "$source_dir/.env")"
  } > "$settings"
  echo "Created $dir. Next: $0 build"
}

build() {
  load
  local new
  new="$(git -C "$repo" rev-parse --short=12 HEAD)"
  [ -z "$(git -C "$repo" status --porcelain)" ] || new="$new-changed"
  docker build -q --target runtime -t "store-online/api:$new" "$repo/apps/api"
  docker build -q --target migrate -t "store-online/migrate:$new" "$repo/apps/api"
  docker build -q -f "$here/web.Dockerfile" -t "store-online/web:$new" "$repo/apps/storefront"
  echo "$new" > "$dir/image-tag"
  echo "Built version $new."
}

copy_data() {
  load
  built
  source_dc exec -T postgres true 2>/dev/null || die "start the local store in $source_dir first"
  dc up -d --wait postgres
  [ "$(as_admin "psql -XAtU store_admin -d store_online -c \"SELECT count(*) FROM pg_tables WHERE schemaname = 'app'\"")" = 0 ] \
    || die "this copy already has data; nothing changed"
  dc up --no-start api
  source_dc exec -T postgres sh -c 'PGPASSWORD="$(cat /run/secrets/postgres_password)" pg_dump -Fc -U "$POSTGRES_USER" "$POSTGRES_DB"' > "$dir/copy.dump"
  as_admin "psql -XqU store_admin -d store_online -v ON_ERROR_STOP=1 -c 'DROP SCHEMA IF EXISTS app'"
  as_admin "pg_restore --single-transaction --exit-on-error -U store_admin -d store_online" < "$dir/copy.dump"
  as_admin "psql -XqU store_admin -d store_online -v ON_ERROR_STOP=1 -c 'UPDATE app.user_sessions SET revoked_at = now() WHERE revoked_at IS NULL'"
  rm -f "$dir/copy.dump"
  local name source_project
  source_project="$(source_dc config --format json | python3 -I -c 'import json, sys; print(json.load(sys.stdin)["name"])')"
  for name in image-store evidence-store; do
    docker run --rm --network none --user 0:0 -v "${source_project}_$name:/from:ro" -v "${project}_$name:/to" \
      --entrypoint sh "$API_IMAGE" -c 'cp -R /from/. /to/ && chown -R 1000:1000 /to'
  done
  echo "Copied the database, the photos and the receipts. Everyone is signed out in the copy."
}

token() {
  load
  local given
  read -rsp 'Cloudflare tunnel token (hidden): ' given
  echo
  [[ "$given" =~ ^[A-Za-z0-9+/=_-]{50,}$ ]] || die "this does not look like a token; paste only the long text after --token"
  (umask 022; printf '%s\n' "$given" > "$secrets/tunnel_token.txt")
  echo "Saved. Next: $0 start"
}

start() {
  load
  built
  grep -q '^basic_auth ' "$secrets/guard.caddy" || die "the site password is missing; the site does not start without it"
  dc up -d --wait postgres redis
  dc --profile migrate run --rm migrate
  dc up -d --wait api edge
  if [ -s "$secrets/tunnel_token.txt" ]; then
    dc --profile tunnel up -d --wait tunnel || {
      dc --profile tunnel stop tunnel
      die "the tunnel did not connect, so the site is not online. Check the internet and run '$0 token' again"
    }
    echo "Online: $STORE_URL and $STAFF_URL"
  else
    echo "Running on this computer only: no tunnel token yet."
  fi
}

backup() {
  load
  local to
  to="${STORE_BACKUP_DIR:-$HOME/store-backups/online}/$(date -u +%Y%m%dT%H%M%SZ)"
  dc up -d --wait postgres
  mkdir -p "$to.part"
  as_admin "pg_dump -Fc -U store_admin store_online" > "$to.part/database.dump"
  docker run --rm --network none --user 0:0 -v "${project}_image-store:/images:ro" -v "${project}_evidence-store:/evidence:ro" \
    --entrypoint tar "$API_IMAGE" -C / -cf - images evidence > "$to.part/files.tar"
  [ -s "$to.part/database.dump" ] && [ -s "$to.part/files.tar" ] || die "the backup is empty"
  mv "$to.part" "$to"
  echo "Saved in $to"
}

case "${1:-}" in
  setup) setup ;;
  build) build ;;
  copy-data) copy_data ;;
  token) token ;;
  start) start ;;
  stop) load; dc --profile tunnel stop ;;
  status) load; dc --profile tunnel ps -a --format 'table {{.Service}}\t{{.Status}}' ;;
  password) load; cat "$dir/site-password.txt" ;;
  new-password) load; built; new_password; dc up -d --wait --force-recreate --no-deps edge; cat "$dir/site-password.txt" ;;
  codes) load; dc logs --no-log-prefix --since 15m api | grep 'dev OTP to' | tail -n 5 || echo "No code in the last 15 minutes." ;;
  backup) backup ;;
  update) backup; build; start ;;
  *) usage ;;
esac
