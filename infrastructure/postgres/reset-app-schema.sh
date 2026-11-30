#!/bin/sh
set -eu

project="${1:?usage: reset-app-schema.sh <compose-project>}"
cd "$(dirname "$0")/../.."

dc() { docker compose -p "$project" "$@"; }
psql_su() { dc exec -T postgres psql -U store_dev -d store_dev -X -v ON_ERROR_STOP=1 "$@"; }

psql_su -c 'DROP SCHEMA IF EXISTS app CASCADE'
psql_su -f /docker-entrypoint-initdb.d/10-roles.sql
dc --profile tools run --rm --no-deps api npm run -s db:deploy
