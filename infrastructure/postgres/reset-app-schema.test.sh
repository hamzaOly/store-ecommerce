#!/bin/sh
set -u

script="$(dirname "$0")/reset-app-schema.sh"
fail=0

check() {
  if [ "$2" != "$3" ]; then
    echo "FAIL: $1 (expected $2, got $3)"
    fail=1
  else
    echo "ok: $1"
  fi
}

env -u RESET_STORE_LOCAL sh "$script" store-local >/dev/null 2>&1
check "refuses store-local without the flag" 3 $?

RESET_STORE_LOCAL=true sh "$script" store-local >/dev/null 2>&1
check "refuses store-local for another flag value" 3 $?

env -u RESET_STORE_LOCAL sh "$script" store-world >/dev/null 2>&1
check "refuses store-world without the flag" 3 $?

sh "$script" >/dev/null 2>&1
check "needs a project name" 2 $?

env -u RESET_STORE_LOCAL sh "$script" store-local 2>&1 | grep -q refused
check "says why it refused" 0 $?

exit "$fail"
