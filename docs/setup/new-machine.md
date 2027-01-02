# New machine setup checklist

Local synthetic development only. Recreates the Stage 2 S2.1 environment on a second Ubuntu machine from the Git repository. Evidence and reasons for each setting are in [verification.md](../architecture/verification.md).

Follow the approval rules in the local teaching file: each changing step is approved one at a time. Steps marked **owner** need `sudo` and are run by the owner, not by Claude.

## What Git does not carry

| Item | Source on the new machine |
|---|---|
| `CLAUDE.local.md` | Copy privately from the old machine (not through Git, chat or email) |
| Claude memory, `~/.claude/projects/<project-dir>/memory/` | Copy privately. `<project-dir>` is derived from the checkout path, for example `-home-<user>-ecommerce`; it changes if the path changes |
| `.secrets/` | Generate new values (step 5). Never copy secrets between machines |
| PostgreSQL volume and `~/store-backups/` | Not needed: synthetic data only. A fresh volume is initialized by `10-roles.sql` and the migration |
| `node_modules/`, `dist/`, `src/generated/`, Prisma `schema-engine` | Rebuilt in steps 7 and 8 |
| Grype cache volume `l10-grype-cache` | Optional; recreated on the first scan |

## 1. Operating system

- [ ] Ubuntu 26.04 LTS (the old machine: Ubuntu 26.04.1 LTS).
- [ ] `id -nG` does not list `docker` or `lxd`. Both grant root-equivalent access (T22, O4).

## 2. Rootless Docker (owner)

```bash
sudo apt install --no-install-recommends docker.io docker-compose-v2 docker-buildx rootlesskit slirp4netns uidmap
sudo systemctl disable --now docker.service docker.socket containerd.service
PATH=/usr/share/docker.io/contrib:$PATH dockerd-rootless-setuptool.sh check
PATH=/usr/share/docker.io/contrib:$PATH dockerd-rootless-setuptool.sh install
```

The Ubuntu package keeps the setup tool outside `PATH`, and `install` may stop because it expects the `docker` client in the same directory. If it stops, finish manually:

```bash
systemctl --user enable --now docker
docker context create rootless --docker "host=unix://$XDG_RUNTIME_DIR/docker.sock"
docker context use rootless
```

- [ ] `docker info` shows `Security Options: rootless` and cgroup v2.
- [ ] Do not add the account to the `docker` group.

## 3. Clone the repository

```bash
git clone https://github.com/hamzaOly/store-ecommerce.git ~/ecommerce
cd ~/ecommerce
git switch stage-2/data-model
```

- [ ] `git log --oneline -1` matches the latest pushed commit.

## 4. Local-only files

- [ ] Copy `CLAUDE.local.md` into `~/ecommerce/`.
- [ ] Add the local excludes. A new clone has none, so `git add -A` would otherwise commit the teaching file:

```bash
printf 'CLAUDE.local.md\n.claude/settings.local.json\n' >> .git/info/exclude
git check-ignore -v CLAUDE.local.md
```

- [ ] Copy the Claude memory directory.
- [ ] Prefer `git add <path>` over `git add -A`.

## 5. Secrets

Run from `~/ecommerce`. It creates nine files, never overwrites an existing one, prints no value, and writes Redis ACL hashes instead of the Redis passwords. The three `*_keys.json` files are keyrings of 32 random bytes each (S3.2): field encryption, phone blind index and OTP hash.

```bash
mkdir -m 700 .secrets
python3 -I - <<'EOF'
import base64, hashlib, json, os, secrets

def put(name, value, mode):
    path = os.path.join('.secrets', name)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
    with os.fdopen(fd, 'w') as f:
        f.write(value + '\n')
    os.chmod(path, mode)

files = {
    'postgres_password.txt': 0o644,
    'pg_migrator_password.txt': 0o644,
    'pg_app_password.txt': 0o644,
    'redis_app_password.txt': 0o644,
    'redis_health_password.txt': 0o644,
}
values = {}
for name, mode in files.items():
    values[name] = secrets.token_urlsafe(32)
    put(name, values[name], mode)

def sha(v):
    return hashlib.sha256(v.encode()).hexdigest()

put('redis_users.acl',
    'user default off\n'
    f"user store_app on #{sha(values['redis_app_password.txt'])} ~store:* &* +@all -@dangerous -@admin\n"
    f"user healthcheck on #{sha(values['redis_health_password.txt'])} resetkeys resetchannels -@all +ping",
    0o644)
for name in ['field_encryption_keys.json', 'phone_index_keys.json', 'otp_hash_keys.json']:
    put(name, json.dumps({'active': 1, 'keys': {'1': base64.b64encode(secrets.token_bytes(32)).decode()}}), 0o644)
print('created', len(files) + 4, 'files')
EOF
```

- [ ] `ls -la .secrets`: directory 700, every file 644 (read inside containers). With `redis_app_password.txt` at 600 the API stops with `EACCES`.
- [ ] For an existing checkout without the three keyrings, run only the keyring loop above; it refuses to overwrite existing files.
- [ ] `git status --short` shows nothing from `.secrets/`.

## 6. Toolchain image

```bash
docker compose --profile tools build api
docker compose --profile tools run --rm --no-deps api sh -c 'node --version; npm --version'
```

- [ ] `v24.24.0` and `12.2.3`.

## 7. Dependencies (needs egress)

```bash
docker compose --profile tools -f compose.yaml -f compose.tooling.yaml run --rm --no-deps api npm ci
```

`allowScripts` in `package.json` allows install scripts for `prisma@7.10.1` and `@prisma/engines@7.10.1` only; npm blocks every other package's scripts.

- [ ] `npm install-scripts ls` lists no blocked package. If it lists the two Prisma packages, run `npm rebuild prisma @prisma/engines --foreground-scripts` with the tooling override.
- [ ] `sha256sum node_modules/@prisma/engines/schema-engine-debian-openssl-3.0.x` is `7116e00278a793ee13db6f0a732c1aaec10f795a37bc02e3a7df3b06b2f1311f`.
- [ ] `npm audit` reports 0 vulnerabilities.

## 8. Offline checks

Without the tooling override:

```bash
docker compose --profile tools run --rm --no-deps api sh -c 'set -e
npx --no-install prisma --version
npm run -s prisma:generate
npx --no-install tsc --noEmit
npm run -s lint
npm run -s build
npm test
npm run test:e2e'
```

- [ ] Every command exits 0.

## 9. Database

```bash
docker compose up -d postgres redis
docker compose ps
docker compose logs postgres | grep 'running /docker-entrypoint-initdb.d/10-roles.sql'
docker compose --profile tools run --rm --no-deps api sh -c 'set -e
npm run -s db:deploy
npm run -s db:status
npm run -s db:check
npm run test:db'
```

- [ ] Both services healthy; the roles script ran once.
- [ ] One migration applied, `Database schema is up to date!`, `No difference detected.`, 4 database tests passed.
- [ ] Never run `prisma migrate reset` or `prisma migrate dev`. Use `infrastructure/postgres/reset-app-schema.sh <compose-project>`. The script refuses the `store-local` project unless `RESET_STORE_LOCAL=yes` is set; use a disposable project name for tests.

## 10. Documentation verifier

```bash
python3 docs/architecture/verify_docs.py
python3 docs/architecture/verify_docs.py --self-test
python3 docs/architecture/verify_docs.py --scan-arabic
```

- [ ] All three exit 0.

## 11. Stop

```bash
docker compose --profile tools -f compose.yaml -f compose.tooling.yaml down
```

`down` without `-v` keeps the database volume.

**Limit:** Setup steps only. They create no application data and authorize no new stage.
