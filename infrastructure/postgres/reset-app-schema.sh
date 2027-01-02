#!/bin/sh
set -eu

project="${1:?usage: reset-app-schema.sh <compose-project>}"
if { [ "$project" = "store-local" ] || [ "$project" = "store-world" ]; } && [ "${RESET_STORE_LOCAL:-}" != "yes" ]; then
  echo "refused: $project is a development project; set RESET_STORE_LOCAL=yes to reset it" >&2
  exit 3
fi

cd "$(dirname "$0")/../.."

dc() { docker compose -p "$project" "$@"; }
psql_su() {
  dc exec -T postgres sh -c 'PGPASSWORD=$(cat /run/secrets/postgres_password) exec psql -U store_dev -d store_dev -X -v ON_ERROR_STOP=1 "$@"' sh "$@"
}

psql_su -c 'DROP SCHEMA IF EXISTS app CASCADE'
psql_su -f /docker-entrypoint-initdb.d/10-roles.sql
dc --profile tools run --rm --no-deps api npm run -s db:deploy
