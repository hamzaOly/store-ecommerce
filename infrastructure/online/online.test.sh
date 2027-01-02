#!/bin/bash
set -u
# Disposable test of the site password and the network layout. Needs Docker; uses a
# stub API, fixture pages and its own compose project. No host ports, no tunnel.

cd "$(dirname "$0")/../.." || exit 1
fail=0
check() {
  if [ "$2" != "$3" ]; then echo "FAIL: $1 (expected $2, got $3)"; fail=1; else echo "ok: $1"; fi
}

T="$(mktemp -d)" || exit 1
P="onlinetest-$$"
TOOLS_IMG="$(sed -n 's/^ *image: \(store-local\/api-tools:[^ ]*\)$/\1/p' compose.yaml | head -1)"
WEB_IMAGE="$(sed -n 's/^FROM \(docker.io\/library\/caddy:[^ ]*\)$/\1/p' infrastructure/online/web.Dockerfile)"
FILES=(-f infrastructure/production/compose.production.template.yaml -f infrastructure/online/compose.online-home.yaml)
dc() { docker compose -p "$P" --env-file /dev/null "${FILES[@]}" -f "$T/stub.yaml" "$@"; }
cleanup() {
  dc down >/dev/null 2>&1
  docker volume rm "${P}_image-store" "${P}_evidence-store" >/dev/null 2>&1
  find "$T" -depth -delete 2>/dev/null
}
trap cleanup EXIT

docker image inspect "$TOOLS_IMG" >/dev/null 2>&1 || { echo "FAIL: build the tools image first (docker compose --profile tools build api)"; exit 1; }

mkdir -p "$T/sec" "$T/storefront/assets" "$T/staff"
for n in postgres_password.txt pg_migrator_password.txt pg_app_password.txt redis_health_password.txt redis_app_password.txt redis_users.acl field_encryption_keys.json phone_index_keys.json otp_hash_keys.json paypal_client_secret.txt tunnel_token.txt; do echo x > "$T/sec/$n"; done
printf '<title>store-marker</title>' > "$T/storefront/index.html"
printf 'export {}' > "$T/storefront/assets/app-abc.js"
printf '<title>staff-marker</title>' > "$T/staff/staff.html"
HASH="$(printf 'right-password\n' | docker run --rm -i --network none "$WEB_IMAGE" caddy hash-password --algorithm bcrypt --bcrypt-cost 11)"
printf 'basic_auth bcrypt "Private test site" {\n\tguest %s\n}\n' "$HASH" > "$T/sec/guard.caddy"

export WEB_IMAGE API_IMAGE=x/api:1 MIGRATE_IMAGE=x/migrate:1 API_ENV_FILE="$PWD/infrastructure/online/api.env" SECRETS_DIR="$T/sec"
export POSTGRES_USER=u POSTGRES_DB=d STORE_DOMAIN=shop.test STAFF_DOMAIN=staff.test STORE_URL=https://shop.test STAFF_URL=https://staff.test

docker compose --env-file /dev/null "${FILES[@]}" --profile tunnel --profile migrate config --format json > "$T/config.json" 2>/dev/null
python3 -I - "$T/config.json" <<'PY'
import json, sys
c = json.load(open(sys.argv[1])); s = c['services']; bad = 0
def check(name, want, got):
    global bad
    if want == got: print('ok:', name)
    else: bad = 1; print(f'FAIL: {name} (expected {want}, got {got})')
check('no service opens a host port', [], [n for n in s if s[n].get('ports')])
check('the tunnel joins only its two networks', ['public', 'tunnel'], sorted(s['tunnel']['networks']))
check('the tunnel gets only its token', ['tunnel_token'], [x['source'] for x in s['tunnel']['secrets']])
check('the edge has no internet access', [True, True], [c['networks'][n].get('internal', False) for n in s['edge']['networks']])
check('only the edge shares a network with the tunnel', ['edge', 'tunnel'], sorted(n for n in s if 'tunnel' in s[n]['networks']))
check('only the PayPal sandbox is used', 'sandbox', s['api']['environment']['PAYPAL_ENV'])
check('no developer switch is set', [], [k for k in s['api']['environment'] if k.startswith('DEV_')])
sys.exit(bad)
PY
check "the layout is safe" 0 $?

cat > "$T/stub.yaml" <<EOF
services:
  api:
    image: $TOOLS_IMG
    entrypoint: ["node", "-e", "require('http').createServer((q,r)=>{r.setHeader('Cache-Control','public, max-age=86400');r.end(JSON.stringify({url:q.url,ip:q.headers['x-store-client-ip']??null,auth:q.headers.authorization??null}))}).listen(3000)"]
    depends_on: !reset {}
    networks: !override [front]
    healthcheck:
      interval: 2s
      retries: 15
  edge:
    healthcheck:
      interval: 1s
    volumes:
      - $T/storefront:/srv/storefront:ro
      - $T/staff:/srv/staff:ro
EOF
cat > "$T/client.mjs" <<'EOF'
import http from 'node:http';
let bad = 0;
const eq = (name, want, got) => { if (want === got) console.log(`ok: ${name}`); else { bad = 1; console.log(`FAIL: ${name} (expected ${want}, got ${got})`); } };
const ask = (host, path, headers = {}) => new Promise((resolve, reject) => {
  http.get({ host: 'edge', port: 8080, path, headers: { Host: host, ...headers } }, (res) => {
    let body = '';
    res.on('data', (c) => { body += c; });
    res.on('end', () => resolve({ status: res.statusCode, body, cache: res.headers['cache-control'] }));
  }).on('error', reject);
});
const basic = (user, password) => ({ Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` });
const good = basic('guest', 'right-password');
const closed = [['shop.test', '/'], ['shop.test', '/assets/app-abc.js'], ['shop.test', '/api/catalog/products'], ['shop.test', '/api/health'], ['staff.test', '/'], ['staff.test', '/api/staff/me']];
for (const [host, path] of closed) {
  const r = await ask(host, path);
  eq(`no password: ${host}${path} is closed`, '401:', `${r.status}:${r.body}`);
}
eq('a wrong password is refused', 401, (await ask('shop.test', '/', basic('guest', 'wrong'))).status);
eq('a wrong user is refused', 401, (await ask('shop.test', '/', basic('admin', 'right-password'))).status);
eq('another host shows nothing', '', (await ask('other.test', '/', good)).body);
eq('the password opens the store', true, (await ask('shop.test', '/', good)).body.includes('store-marker'));
eq('the password opens the staff site', true, (await ask('staff.test', '/', good)).body.includes('staff-marker'));
const api = await ask('shop.test', '/api/catalog/products', { ...good, 'Cf-Connecting-Ip': '203.0.113.7', 'X-Forwarded-For': '198.51.100.1', 'X-Store-Client-IP': '198.51.100.2' });
eq('the API answers', 200, api.status);
const seen = api.status === 200 ? JSON.parse(api.body) : {};
eq('the API sees the visitor address from Cloudflare', '203.0.113.7', seen.ip);
eq('the site password does not reach the API', null, seen.auth);
eq('Cloudflare may not keep an API file', 'private, max-age=86400', api.cache);
eq('Cloudflare may not keep an asset', 'private, max-age=31536000, immutable', (await ask('shop.test', '/assets/app-abc.js', good)).cache);
eq('the store host still blocks staff routes', 404, (await ask('shop.test', '/api/staff/me', good)).status);
eq('the staff host still blocks store routes', 404, (await ask('staff.test', '/api/cart', good)).status);
process.exit(bad);
EOF
chmod -R a+rX "$T"
client() { docker run --rm --network "${P}_tunnel" --user 1000:1000 --read-only --cap-drop ALL --entrypoint node -v "$T/client.mjs:/t/client.mjs:ro" "$TOOLS_IMG" /t/client.mjs; }

dc up -d --wait api edge >/dev/null 2>&1; check "the edge starts" 0 $?
client > "$T/client.log" 2>&1; check "every password check passes" 0 $?
cat "$T/client.log"

: > "$T/sec/guard.caddy"
dc up -d --wait --force-recreate --no-deps edge >/dev/null 2>&1
client > "$T/client2.log" 2>&1; check "the checks fail when the password is missing" 1 $?
grep -q '^FAIL: no password: shop.test/ is closed' "$T/client2.log"; check "the failure names the open page" 0 $?

rm -f "$T/sec/guard.caddy"
dc up -d --force-recreate --no-deps edge >/dev/null 2>&1; check "the edge does not start without the password file" 1 $?

exit $fail
