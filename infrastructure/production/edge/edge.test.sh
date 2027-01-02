#!/bin/bash
set -u
# Disposable edge test. Needs Docker and network access for the image pull.
# Uses a stub API, fixture sites and an internal CA on a throwaway compose project; no host ports.

cd "$(dirname "$0")/../../.."
fail=0
check() {
  if [ "$2" != "$3" ]; then echo "FAIL: $1 (expected $2, got $3)"; fail=1; else echo "ok: $1"; fi
}

T="$(mktemp -d)"
P="edgetest-$$"
EDGE_DIR=infrastructure/production/edge
TEMPLATE=infrastructure/production/compose.production.template.yaml
OVERLAY="$EDGE_DIR/compose.edge.template.yaml"
TOOLS_IMG="$(sed -n 's/^ *image: \(store-local\/api-tools:[^ ]*\)$/\1/p' compose.yaml | head -1)"
CADDY_IMG="$(sed -n 's/^ *image: \(docker.io\/library\/caddy:[^ ]*\)$/\1/p' "$OVERLAY")"

cleanup() {
  docker compose -p "$P" -f "$OVERLAY" -f "$T/stub.yaml" down -v >/dev/null 2>&1
  find "$T" -depth -delete 2>/dev/null
}
trap cleanup EXIT

[ -n "$TOOLS_IMG" ] && [ -n "$CADDY_IMG" ]; check "images found in the compose files" 0 $?
docker image inspect "$TOOLS_IMG" >/dev/null 2>&1 || { echo "FAIL: build the tools image first (docker compose --profile tools build api)"; exit 1; }

mkdir -p "$T/cfg" "$T/cfg-nocsp" "$T/web/storefront/assets" "$T/web/staff" "$T/sec"
printf '{\n\tlocal_certs\n}\n' > "$T/cfg/global.caddy"
cp "$T/cfg/global.caddy" "$T/cfg-nocsp/global.caddy"
cp "$EDGE_DIR/Caddyfile.template" "$T/cfg/Caddyfile"
grep -v 'Content-Security-Policy' "$EDGE_DIR/Caddyfile.template" > "$T/cfg-nocsp/Caddyfile"
printf '<!doctype html><title>store</title><script type="module" src="/assets/app-abc.js"></script>' > "$T/web/storefront/index.html"
printf 'export {}' > "$T/web/storefront/assets/app-abc.js"
printf '<!doctype html><title>staff-marker</title>' > "$T/web/staff/staff.html"
for n in postgres_password.txt pg_migrator_password.txt pg_app_password.txt redis_health_password.txt redis_app_password.txt redis_users.acl field_encryption_keys.json phone_index_keys.json otp_hash_keys.json; do echo x > "$T/sec/$n"; done
: > "$T/env"
chmod -R a+rX "$T"

export STORE_HOST=shop.test STAFF_HOST=staff.test EDGE_CONFIG_DIR="$T/cfg" WEB_ROOT="$T/web"
export API_IMAGE=x/api:1 MIGRATE_IMAGE=x/migrate:1 API_ENV_FILE="$T/env" SECRETS_DIR="$T/sec" POSTGRES_USER=u POSTGRES_DB=d

docker compose -f "$TEMPLATE" -f "$OVERLAY" config --quiet >/dev/null 2>&1; check "the overlay merges with the production template" 0 $?

cat > "$T/stub.yaml" <<EOF
services:
  api:
    image: $TOOLS_IMG
    entrypoint: ["node", "-e", "require('http').createServer((q,r)=>{r.setHeader('Content-Security-Policy',\"default-src 'none'\");r.setHeader('Content-Type','application/json');r.end(JSON.stringify({url:q.url,ip:q.headers['x-store-client-ip']??null}))}).listen(3000)"]
    user: "1000:1000"
    read_only: true
    cap_drop: [ALL]
    networks: [front]
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
      interval: 2s
      timeout: 3s
      retries: 15
  edge:
    ports: !reset []
    networks:
      front:
        aliases: [shop.test, staff.test]
networks:
  front:
    internal: true
EOF
cat > "$T/client.mjs" <<'EOF'
const STORE_CSP = "default-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; style-src 'self' https://accounts.google.com/gsi/style; img-src 'self' data:; font-src 'self'; connect-src 'self' https://accounts.google.com/gsi/; frame-src https://accounts.google.com/gsi/; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
import https from 'node:https';
let bad = 0;
const raw = (host, path, headers = {}) => new Promise((resolve, reject) => {
  const req = https.request({ host, path, method: 'GET', headers, servername: host }, (res) => {
    let body = '';
    res.on('data', (c) => { body += c; });
    res.on('end', () => resolve({ status: res.statusCode, body }));
  });
  req.on('error', reject);
  req.end();
});
const eq = (name, want, got) => { if (want === got) console.log(`ok: ${name}`); else { bad = 1; console.log(`FAIL: ${name} (expected ${want}, got ${got})`); } };
const has = (name, cond) => eq(name, true, Boolean(cond));
async function get(url, init) {
  for (let i = 0; i < 30; i++) {
    try { return await fetch(url, init); } catch { await new Promise((r) => setTimeout(r, 1000)); }
  }
  throw new Error(`no answer from ${url}`);
}
const page = await get('https://shop.test/');
eq('store page answers 200', 200, page.status);
eq('page CSP', STORE_CSP, page.headers.get('content-security-policy'));
eq('page referrer policy', 'strict-origin-when-cross-origin', page.headers.get('referrer-policy'));
eq('page nosniff', 'nosniff', page.headers.get('x-content-type-options'));
eq('page frame option', 'DENY', page.headers.get('x-frame-options'));
has('page permissions policy denies camera', (page.headers.get('permissions-policy') ?? '').includes('camera=()'));
eq('page opener policy', 'same-origin-allow-popups', page.headers.get('cross-origin-opener-policy'));
eq('page resource policy', 'same-origin', page.headers.get('cross-origin-resource-policy'));
eq('HSTS has a short max-age only', 'max-age=86400', page.headers.get('strict-transport-security'));
eq('the page is not cached', 'no-cache', page.headers.get('cache-control'));
eq('the server name is hidden', null, page.headers.get('server'));
const asset = await get('https://shop.test/assets/app-abc.js');
eq('a hashed asset answers 200', 200, asset.status);
has('a hashed asset is immutable', (asset.headers.get('cache-control') ?? '').includes('immutable'));
const route = await get('https://shop.test/some/client/route');
has('an unknown path falls back to the app', (await route.text()).includes('<title>store</title>'));
const api = await get('https://shop.test/api/catalog/products');
eq('the API path is proxied without its prefix', '/catalog/products', (await api.json()).url);
eq('the API keeps its own CSP', "default-src 'none'", api.headers.get('content-security-policy'));
eq('HSTS also covers the API', 'max-age=86400', api.headers.get('strict-transport-security'));
for (const path of ['/api/staff/me', '/api/STAFF/me', '/api/Staff/me', '/api//staff/me', '/api/catalog/../staff/me', '/api/catalog/%2e%2e/staff/me', '/api/%73taff/me', '/api/staffx', '/api/staff', '/api', '/api/', '/API/staff/me', '/API/auth/session', '/api/health']) {
  const r = await raw('shop.test', path);
  eq(`store host blocks ${path}`, '404:', `${r.status}:${r.body}`);
}
for (const prefix of ['auth/session', 'catalog/products', 'cart', 'checkout', 'orders/ST-1', 'payment-methods', 'store-options']) {
  const r = await raw('shop.test', `/api/${prefix}?a=1`);
  eq(`store host passes /api/${prefix}`, `200:/${prefix}?a=1`, `${r.status}:${r.status === 200 ? JSON.parse(r.body).url : r.body}`);
}
const mixed = await raw('shop.test', '/api/Catalog/products');
eq('store host passes a mixed-case allowed prefix', 200, mixed.status);
const seen = await raw('shop.test', '/api/catalog/products');
eq('the stub receives a client IP', true, /^[0-9a-f.:]+$/i.test(JSON.parse(seen.body).ip ?? ''));
const spoof = await raw('shop.test', '/api/catalog/products', { 'X-Store-Client-IP': '1.2.3.4' });
const spoofIp = JSON.parse(spoof.body).ip;
eq('a client-sent client IP header is overwritten', true, spoofIp !== '1.2.3.4' && /^[0-9a-f.:]+$/i.test(spoofIp ?? ''));
const spoofList = await raw('shop.test', '/api/catalog/products', { 'X-Store-Client-IP': '1.2.3.4, 5.6.7.8' });
eq('a client-sent list is overwritten', true, !String(JSON.parse(spoofList.body).ip).includes('1.2.3.4'));
for (const path of ['/api/catalog/products', '/api/auth/session', '/api/checkout', '/api/health', '/api/STAFFx']) {
  const r = await raw('staff.test', path);
  eq(`staff host blocks ${path}`, '404:', `${r.status}:${r.body}`);
}
for (const path of ['/api/staff/me', '/api/STAFF/me', '/api/staff']) {
  const r = await raw('staff.test', path);
  eq(`staff host passes ${path}`, 200, r.status);
}
eq('staff host strips the prefix', '/staff/me', JSON.parse((await raw('staff.test', '/api/staff/me')).body).url);
const staff = await get('https://staff.test/');
eq('staff page answers 200', 200, staff.status);
has('staff page is the staff app', (await staff.text()).includes('staff-marker'));
eq('staff page CSP', CSP, staff.headers.get('content-security-policy'));
const plain = await get('http://shop.test/path?x=1', { redirect: 'manual' });
eq('plain HTTP redirects', 308, plain.status);
eq('the redirect goes to HTTPS', 'https://shop.test/path?x=1', plain.headers.get('location'));
process.exit(bad);
EOF
chmod a+r "$T/stub.yaml" "$T/client.mjs"

dc() { docker compose -p "$P" -f "$OVERLAY" -f "$T/stub.yaml" "$@"; }
client() { docker run --rm --network "${P}_front" --user 1000:1000 --read-only --cap-drop ALL --entrypoint node -e NODE_TLS_REJECT_UNAUTHORIZED=0 -v "$T/client.mjs:/t/client.mjs:ro" "$TOOLS_IMG" /t/client.mjs; }

docker run --rm -v "$T/cfg:/etc/caddy:ro" -e STORE_HOST -e STAFF_HOST "$CADDY_IMG" caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1; check "the Caddyfile validates" 0 $?

dc up -d --wait api >/dev/null 2>&1; check "the stub API is healthy" 0 $?
dc up -d edge >/dev/null 2>&1; check "the edge starts read-only" 0 $?
client > "$T/client.log" 2>&1; check "every edge check passes" 0 $?
cat "$T/client.log"

EDGE_CONFIG_DIR="$T/cfg-nocsp" dc up -d --force-recreate edge >/dev/null 2>&1; check "the edge restarts without the CSP line" 0 $?
client > "$T/client2.log" 2>&1; check "the checks fail without the CSP line" 1 $?
grep -q '^FAIL: page CSP' "$T/client2.log"; check "the failure names the CSP" 0 $?

exit $fail
