#!/usr/bin/env bash
set -euo pipefail
umask 077

usage() {
  cat >&2 <<'TXT'
Local development only. Keeps the synthetic staff logins working between sessions.

  staff-login.sh setup  [owner|finance|sales]   create once and save; does nothing if already active
  staff-login.sh rotate [owner|finance|sales]   replace password and TOTP secret, save the new ones
  staff-login.sh code   [owner|finance|sales]   print the current 6-digit code from the saved secret
  staff-login.sh qr     [owner|finance|sales]   show the TOTP secret for an authenticator app

Role defaults to owner. Files live in ${STORE_DEV_DIR:-$HOME/.store-world}, mode 600, outside the repo.
TXT
  exit 2
}

action="${1:-}"
role="${2:-owner}"
case "$role" in owner|finance|sales) ;; *) usage ;; esac
dir="${STORE_DEV_DIR:-$HOME/.store-world}"
file="$dir/dev.$role.env"
repo="$(cd "$(dirname "$0")/../.." && pwd)"

field() {
  sed -n "s/^$1=//p" "$file" | head -n 1
}

need_file() {
  if [ ! -f "$file" ]; then
    echo "No saved login at $file. Run: $0 setup $role" >&2
    exit 1
  fi
}

enroll() {
  mkdir -p "$dir"
  chmod 700 "$dir"
  tmp="$(mktemp "$dir/.dev.$role.XXXXXX")"
  trap 'rm -f "$tmp"' EXIT
  (cd "$repo" && docker compose --profile tools run --rm --no-deps -T api \
    node scripts/dev-staff.ts --only "$role" --format=env "$@") >"$tmp"
  if [ -s "$tmp" ]; then
    chmod 600 "$tmp"
    mv "$tmp" "$file"
    echo "Saved to $file (mode 600)."
    echo "Next: $0 qr $role   then add it to your authenticator app once."
  elif [ -f "$file" ]; then
    echo "dev.$role already works. Saved login kept: $file"
  else
    echo "dev.$role already works, but no saved login is on this machine." >&2
    echo "Run: $0 rotate $role   (the old password and code stop working)" >&2
    exit 1
  fi
}

case "$action" in
  setup) enroll ;;
  rotate) enroll --rotate ;;
  code)
    need_file
    echo "login: $(field login)"
    python3 -I - "$file" <<'PY'
import base64, hashlib, hmac, struct, sys, time
secret = None
with open(sys.argv[1]) as f:
    for line in f:
        if line.startswith("totp_secret="):
            secret = line.strip().split("=", 1)[1]
key = base64.b32decode(secret + "=" * (-len(secret) % 8), casefold=True)
now = int(time.time())
digest = hmac.new(key, struct.pack(">Q", now // 30), hashlib.sha1).digest()
offset = digest[-1] & 15
code = (struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF) % 1000000
print(f"code:  {code:06d}  ({30 - now % 30}s left)")
PY
    ;;
  qr)
    need_file
    if command -v qrencode >/dev/null 2>&1; then
      field totp_uri | qrencode -t ansiutf8
      echo "Scan with Google Authenticator, Microsoft Authenticator or Aegis."
    else
      echo "qrencode not installed (sudo apt install qrencode). Type this setup key instead:"
      field totp_secret | sed 's/.\{4\}/& /g'
    fi
    echo "Account: dev.$role   Type: time based   Digits: 6"
    ;;
  *) usage ;;
esac
