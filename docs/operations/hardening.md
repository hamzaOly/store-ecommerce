# Local hardening notes (Stage 14, local part)

Everything here was done and tested on this machine with synthetic data. Nothing is deployed and nothing production was activated.

## API image

`apps/api/Dockerfile` is a multi-stage build: build, production dependencies, runtime.

| Property | Value |
|---|---|
| Base | the same pinned Node 24.24.0 image as the local tooling image |
| Dependencies | `npm ci --omit=dev --omit=optional`: 131 packages (a full install is 437) |
| Why `--omit=optional` | `prisma` and `typescript` are optional peers of `@prisma/client`; npm keeps them as `devOptional`, so `--omit=dev` alone installs them (263 packages, 388 MB). The only real optional package is `pg-cloudflare`, which Node does not use |
| User | `1000:1000`, no shell login, files owned by root and read-only to the app |
| Filesystem | the image writes nothing; run it with a read-only root and no added capabilities |
| Size | about 119 MB of image content, 114 MB of dependencies, 8.9 MB of built code |

Smoke test done: the image ran read-only and non-root on the disposable stack and answered `/health` and `/catalog/products`; a write inside `/app` failed with "Read-only file system". Build it with `docker build -f apps/api/Dockerfile -t store-api:<tag> apps/api`, then scan it with Grype and pin it by digest before any use.

## Redis

- The application user `store_app` is limited to keys that start with `store:` (`~store:*`). The rate limiter writes `store:rl:<bucket>:<subject>`. Tested on a disposable Redis: `SET` and `EVAL` on `store:rl:*` work, any other key returns `NOPERM`, and `FLUSHALL` and `KEYS` are refused.
- Existing local `.secrets/redis_users.acl` files still say `~*`. To apply the change locally, edit the line of `store_app` to `~store:*` and recreate Redis (`docker compose up -d --force-recreate redis`). The setup steps in `docs/setup/new-machine.md` now generate the narrow rule.
- Bundled Redis modules are disabled by mounting an empty tmpfs over `/usr/local/lib/redis/modules`. The application uses only strings and one Lua script; modules add attack surface and licence terms (some are AGPL or source-available) that need a separate legal review (see the launch checklist).
- Log line `modified=1` in the startup banner: the official image reports a modified build because Debian patches the source. It is not a sign of tampering. Verify the image by its pinned digest, not by that flag.
- Log line "Memory overcommit must be enabled": the host needs `vm.overcommit_memory=1` so a background save or replication cannot fail under low memory. The local stack has no persistence, so it is harmless here. On a production host the owner or the host provider sets `sysctl vm.overcommit_memory=1` (persisted in `/etc/sysctl.d/`). This needs root on the host and is not done by this repository.

## PostgreSQL

- `compose.yaml` now initializes a new volume with `POSTGRES_INITDB_ARGS="--auth-local=scram-sha-256 --auth-host=scram-sha-256"`. Loopback and socket connections no longer use `trust`. Checked on a fresh disposable volume: `pg_hba.conf` has only `scram-sha-256` lines, `psql` without a password fails with "no password supplied", migrations apply and the database tests pass.
- This setting only applies when a volume is created. The existing development volume keeps `trust` until it is recreated:
  1. Take a backup if the data matters: `docker compose exec postgres pg_dump -U store_dev -Fc store_dev > backup.dump` (the dump needs the password only after the change).
  2. `docker compose down` and remove the volume (`docker volume rm store-local_postgres-data`). This deletes the local data and needs your decision.
  3. `docker compose up -d --wait postgres`, then apply migrations and the demo seed again.
- `infrastructure/postgres/reset-app-schema.sh` passes the superuser password from the secret file, so it works with both kinds of volume.

## Application guard

In production the app refuses to start without a real `OTP_SENDER` (an unset value used to select the in-memory sender, so no code would ever reach a customer). No real sender exists yet.

## Client address

Behind the edge every connection comes from the edge container, so the API reads the client address through one helper, `apps/api/src/net/client-address.ts`, in the seven places that used the socket address (rate-limit guard, actor limiter, permission guard, customer and staff session guards, and the two controllers). `CLIENT_IP_HEADER` (production value `x-store-client-ip`, set by the edge from `{client_ip}`) names the header. The header is used only when the socket peer is a private, loopback or link-local address (the edge container) and the header holds exactly one valid IPv4 or IPv6 address; IPv4-mapped IPv6 is normalised. A public peer, a list, a port, an empty or an invalid value falls back to the socket address. With the variable unset (local development) behaviour is unchanged. `trust proxy` stays off. `scripts/ops-preflight.ts` fails when `NODE_ENV=production` and `CLIENT_IP_HEADER` is missing or empty. The variable is read once, in `configureApp`.

Limit: the check that the peer is private trusts the production network layout (only the edge can reach the API on the private network). If the API is ever published on a private address that other machines can reach, they could set the header themselves.

## Edge settings left for the production host

Security headers (CSP, frame, content type, permissions and cross-origin policies), TLS, HSTS and a WAF are set at the edge in front of the static sites; the local Vite preview server does not set them (ZAP baseline, Stage 13). `infrastructure/production/` holds templates with no real values.

### Edge template

`infrastructure/production/edge/` holds an edge template (Caddy 2.11.9, pinned by digest): `Caddyfile.template`, `compose.edge.template.yaml` (an overlay for the production template) and two tests, `edge.test.sh` and `csp-check.mjs`. It serves the storefront and the staff site on two host names from read-only volumes, proxies an allowlist of `/api` paths to the API with the prefix removed, and redirects HTTP to HTTPS.

- Page headers: a strict CSP (`default-src 'self'`, `script-src 'self'`, `style-src 'self'`, `frame-ancestors 'none'`, `base-uri 'none'`, `form-action 'self'`, `object-src 'none'`), `Referrer-Policy: no-referrer`, `nosniff`, `X-Frame-Options: DENY`, a `Permissions-Policy` that denies camera, microphone, geolocation, payment and USB, and `same-origin` opener and resource policies. They apply to the static pages only, so the API keeps its own stricter headers.
- API allowlist per host: the storefront host forwards only `/api/auth`, `/api/catalog`, `/api/cart`, `/api/checkout`, `/api/orders` and `/api/payment-methods`; the staff host forwards only `/api/staff`. Each prefix must be followed by `/` or the end of the path. Every other `/api` path answers 404 at the edge, on both hosts, so the staff routes cannot be reached through the storefront host (for example to bypass an access layer in front of the staff host only). Matching is case-insensitive on the prefix; `//`, `..`, percent-encoded letters and look-alike names such as `/api/staffx` do not match. The set comes from the frontends: the storefront calls only the six prefixes above and the staff site calls only `/api/staff`. A new controller prefix used by a site must be added to the matching list in `Caddyfile.template` and to `edge.test.sh`.
- The edge sends the client address to the API in `X-Store-Client-IP` (`{client_ip}`), replacing any value the client sent. The edge does not yet trust forwarded headers from a tunnel or CDN (`trusted_proxies`); that is for the change that adds one.
- The private test copy (`infrastructure/online/`) reuses this template behind Cloudflare Tunnel. Its own `global.caddy` trusts `Cf-Connecting-Ip` from private networks only, and two files in `guard/` add a password to both sites and mark every `public` response `private`, so Cloudflare does not keep it. Production mounts no `guard/` directory, and the import is then empty.
- HSTS is `max-age=86400` on both hosts, without `includeSubDomains` or `preload`. Raising it is a decision for the owner; preload is hard to undo.
- Caching: `/assets/*` is immutable for a year, everything else is `no-cache`. The `Server` header is removed.
- The container is read-only, drops all capabilities except `NET_BIND_SERVICE`, and sits on `front` and a new `public` network. Required variables: `STORE_HOST`, `STAFF_HOST`, `EDGE_CONFIG_DIR` (the `Caddyfile` and a `global.caddy`) and `WEB_ROOT` (`storefront/` and `staff/`).
- Open: domain, DNS and certificates (ACME or the provider's), how the built sites reach the host, the final HSTS values, a WAF and rate limits at the edge, and a CSP change when Google or Apple sign-in scripts are added. The storefront reads the body of an error response, so a page no longer holds the `/api/auth/session` request open, and the browser check waits for `networkidle`.

## Production compose template

`infrastructure/production/compose.production.template.yaml` describes a single-host layout: PostgreSQL, Redis, the API and a one-shot `migrate` job (profile `migrate`). It is a template and is never started by this repository.

- Every service is read-only, drops all capabilities, sets `no-new-privileges` and restarts `unless-stopped`. No service publishes a port.
- The `db`, `cache` and `front` networks are internal. PostgreSQL and Redis are on their own internal network only; the API also joins `front` (for the future edge service) and `egress` (SMTP and the OTP vendor).
- Product photos and payment evidence use two separate volumes, `image-store` and `evidence-store`, at `/data/images` and `/data/evidence`; the runtime image creates both directories owned by user 1000.
- The image, the env file and the secrets directory come from required variables (`API_IMAGE`, `MIGRATE_IMAGE`, `API_ENV_FILE`, `SECRETS_DIR`, `POSTGRES_USER`, `POSTGRES_DB`), so a missing value stops `docker compose config`. Run `node scripts/ops-preflight.ts --file <env file>` on the env file first.
- With a managed PostgreSQL, remove the `postgres` service and set `PGHOST`.

Open gaps (none is solved by the template):

1. The API connects to PostgreSQL without TLS (`prisma.service.ts` sets no `ssl` option). On one host over an internal network this is acceptable; with a managed PostgreSQL TLS must be added to the code first.
2. The static web and edge service has a tested template in `infrastructure/production/edge/` (see Edge template above); it is not part of the production compose file and waits for the hosting choice, the domain and the certificates.
3. `infrastructure/postgres/10-roles.sql` also creates an empty `store_shadow` database, which only local Prisma work uses. On a production host it is unused; drop it or give production its own roles script.

Closed in the migrate image change: the production runtime image has no `prisma`, so `apps/api/Dockerfile` now has a `migrate` stage (the build stage plus `scripts/verify-migrations.ts`, user 1000, the two steps of `npm run db:deploy` run with `node`; the image has no npm). Build it with `--target migrate`; it is large (about 1.3 GB on disk) because it carries the full dependencies, so keep it out of the serving path and scan and pin it by digest like the API image. `prisma.config.ts` and `verify-migrations.ts` read `PGHOST`, `PGPORT` and `PGDATABASE` (defaults `postgres`, 5432, `store_dev`, so the local stack is unchanged). A wrong `PGDATABASE` makes `verify-migrations` fail with code `3D000` before anything is applied.

## Image hardening

The `runtime` and `migrate` images have no npm, runs on the pinned Node 24.24.0 base with glibc upgraded in place, and the backup image builds `age` from source with a current Go. The rescan and its limits are in `verification.md` ("Image hardening and rescan — 2026-12-10"). Rescan of 2026-12-12 (Critical and High): `runtime` 0 and 57, `migrate` 0 and 57, backup 1 and 90. Open points: Debian findings with no fix (56 `wont-fix` and one `not-fixed`, `CVE-2026-148636` in perl, in each API image; 87 `wont-fix` and four `not-fixed` in the backup image), the `--only-upgrade` layers are not pinned to a package version, and the production template pins an older PostgreSQL digest than the backup image.

## Backups

`infrastructure/backup/` holds a backup image (the pinned PostgreSQL 18.7 image plus `age` 1.4.0 built from source, user 1000), the scripts and an overlay for the production template; the procedure is runbook section 9.

- One archive per run, encrypted with age to one or more public keys: database dump, photo volume, evidence volume, manifest with hashes and row counts. The private keys never reach the host.
- The dump runs as `store_migrator` (it owns every object; the schema has no row-level security), so the job needs no superuser password.
- The backup service is read-only, drops all capabilities, is on the `db` network only, gets only the migrator secret and mounts both volumes read-only.
- Retention is off by default; nothing is deleted unless `BACKUP_KEEP_LAST` is set.
- The off-site copy is a command the owner supplies (`BACKUP_UPLOAD_COMMAND`); none is chosen. Until it is set the backup sits on the same host as the database and does not protect against losing the host.

Open points: schedule, retention, off-site command and key holders are owner decisions; a crash can leave a plaintext `.work-*` directory in `BACKUP_DIR`; the row counts in the manifest are taken right after the dump, not in its snapshot; the job runs only when something starts it (no timer is provided).
