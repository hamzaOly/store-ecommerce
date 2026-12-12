# Operations runbooks (draft for owner review)

Written from what the code does today. Limits, deadlines, contacts and thresholds are owner decisions and appear as `<owner decides>`; nothing here invents them. All routes need a staff session with the named role; money screens ask for a fresh second factor.

## 1. Finance daily reconciliation

Goal: every payment seen by the wallet matches an order, and nothing waits unnoticed.

1. Open the Finance inbox (`GET /staff/finance/orders`): new orders wait for the customer's WhatsApp message.
2. For each order, when the customer's message arrives from the order's phone, confirm it (`POST /staff/finance/orders/:reference/message-receipt`).
3. Check the wallet. For each credit, record the verification with the exact credited amount, the wallet transaction reference and the evidence image (`POST /staff/finance/orders/:reference/verifications`). The status follows the sum: exact is paid, more is overpaid, less is underpaid. A reference can be used once.
4. Open payment exceptions (`GET /staff/payment-exceptions`): underpaid, overpaid and late credits. For an underpayment, record the notice to the customer once; the settlement window `<owner decides: minutes>` starts at the first mismatch.
5. End of day: reports (`GET /staff/reports/revenue`, `/open-refunds`, `/suppliers`) and the postings export (`/staff/reports/postings.csv`). Compare the wallet statement with the verified credits; list any difference in the day log with the order reference.
6. Never edit a recorded payment. A wrong entry is corrected by a documented reversal or refund by a second Finance user.

## 2. Supplier exceptions

For orders that include supplier-fulfilled lines (`GET /staff/suppliers/orders`):

1. Check availability and cost before a purchase order (`POST .../orders/:reference/checks`). If the offer is stale or unavailable, do not create the order; tell Sales and offer the customer a change or a refund path.
2. Create the purchase order once (`POST .../purchase-orders`). Repeating the same request returns the same order. A partial confirmation creates a new version (`POST .../orders/:reference/versions`).
3. Record the supplier's reply: confirmation (`POST /staff/suppliers/purchase-orders/:id/confirmations`), failure (`.../failures`), or a status change (`.../status`).
4. A failure after payment: tell Finance at once so the customer is refunded or offered an alternative; supplier response time targets are `<owner decides>`.
5. Month end: compare supplier invoices with recorded purchase orders (`/staff/reports/suppliers`). Payables, deposits and credits follow `<owner decides>`.

## 3. Refunds

1. Ask: Finance requests a refund on a paid order with a reason and an amount up to the verified credits (`POST /staff/orders/:reference/refunds`). The request key makes repeats safe.
2. Approve: a second Finance user approves (`POST /staff/refunds/:id/finance-approval`). Above the threshold `<owner decides: amount>` the Store Owner also approves (`.../owner-approval`).
3. Send: Finance sends the money from the wallet and records the outbound reference (`POST /staff/refunds/:id/executions` with `TRANSFER_SENT`). A reference can be used once.
4. Complete: upload the proof and mark `VERIFIED_COMPLETE`. If the transfer failed, record `FAILED`; the capacity is freed and a new attempt can be made.
5. Legal and financial limits and deadlines for refunds are `<owner decides, with legal review>`.

## 4. Incident and on-call

1. Classify: customer-visible outage, wrong money state, data exposure, or security event (`GET /staff/security-events`).
2. Contain first: stop the cause (disable the route at the edge, revoke sessions with `POST /staff/auth/sessions/:id/revoke`, rotate a key with the keyring procedure) before investigating.
3. Preserve: copy the relevant audit rows (`GET /staff/audit-logs`, CSV export) and logs; do not delete data.
4. Decide with the owner: customer notice, legal notice and any regulator contact are `<owner decides>`.
5. Record: timeline, cause, fix, follow-up in the incident log. On-call roster, contact method and response times are `<owner decides>`.

## 5. Backup, restore and rollback

- Backup: section 9 (`infrastructure/backup`) makes one encrypted archive of the database, the image volume and the evidence volume. Schedule, retention, off-site location and key holders are `<owner decides>`.
- Restore drill (done locally with synthetic data): restore into a fresh volume, drop the empty `app` schema the init script creates, `pg_restore --exit-on-error`, compare per-table row counts, run `prisma migrate status`, start the app, read the catalog, open one product photo and one payment receipt. Repeat on the real system before launch and after every schema change; the target restore time is `<owner decides>`. The scripted drill is in section 9.
- Application rollback: deploy the previous image by digest. Migrations are forward only; a migration that cannot run on old code needs a documented plan before it ships.
- Data rollback: restore to a new database, verify, then switch the app to it. Never restore over the live database.

## 6. Alerts to configure

| Alert | Source | Why |
|---|---|---|
| New order waiting for Finance | the existing Finance alert mail; warning log `finance alert failed` when it cannot send | An order is waiting and nobody was told |
| Health check failing | `/health` | Outage |
| Rate limit store unavailable | warning log `rate limit store unavailable` | Redis down; some routes fail closed |
| Hold release failing | warning log `hold release failed` | Stock held longer than allowed |
| Security events of severity HIGH or CRITICAL | `/staff/security-events` | Possible attack |
| Payment exceptions older than the settlement window | `/staff/payment-exceptions` | Customer money without a decision |
| Refunds not completed after `<owner decides>` hours | `/staff/reports/open-refunds` | Customer waiting for money |
| Backup job failed or older than `<owner decides>` | backup tool | No recovery point |
| Disk, memory and database connections | host monitoring | Capacity |
| Certificate expiry | edge | Customers see errors |

## 6. First store owner (break-glass, once)

The database refuses a user who grants a role or a location to themselves, so the first owner cannot be made from the staff screen. A person with host access runs the script as `store_migrator`; it never prints the database password, and the invite token is a secret shown once.

1. `node scripts/ops-bootstrap-owner.ts create-owner <login>` is a dry run (nothing is saved). Add `--yes` to create the account, the `store_owner` role and an invite. It refuses when any active store owner exists or the login exists. Give the token to the owner over a private channel; the owner finishes the invite on the staff screen (password and authenticator code).
2. The owner creates the warehouse and its location on the staff screen.
3. `node scripts/ops-bootstrap-owner.ts grant-locations <login>` (dry run, then `--yes`) grants every active location. It refuses unless that user is the only active owner, holds no grant yet, and at least one active location exists.
4. The owner invites a second owner and grants locations from the staff screen; the script then refuses to run again.
5. Check the record: a `role.grant` audit row, a `location_grant` audit row per grant, and the `staff.break_glass_invite` and `staff.break_glass_grant` security events (severity HIGH).

## 7. Pre-deploy environment check

Run before every production deploy, from `apps/api`, against the exact environment the `app` service will receive: `node scripts/ops-preflight.ts --file <env file>` (or without `--file` to read the current process environment). It exits 0 when clean, 1 when a problem is found and 2 when the file cannot be read. It fails when `NODE_ENV` is not `production` or when any variable starting with `DEV_` has a value (for example `DEV_FIXED_OTP`, `DEV_SKIP_STEP_UP`, `DEV_RATE_LIMIT_SCALE`, `DEV_FINANCE_WHATSAPP_E164`). It prints variable names only, never values. The app also refuses to start with these set when `NODE_ENV=production`; the check covers the case where `NODE_ENV` itself is wrong.

## 8. Apply database migrations

Run on the production host after a new API image is chosen and before it starts serving. Needs `MIGRATE_IMAGE` (the `--target migrate` image, pinned by digest like the API image), `POSTGRES_DB` and the secrets directory.

1. Back up first (section 5). Migrations are forward only.
2. `docker compose --profile migrate run --rm migrate` runs the same two steps as `npm run db:deploy` without npm (the image has none; keep the `CMD` of the `migrate` stage in step with that script): `verify-migrations` compares the migration files with the lock file and with the database, then `prisma migrate deploy` applies what is pending.
3. Success prints `OK: <n> migrations, <n> applied` and `All migrations have been successfully applied` (or `No pending migrations to apply` on a repeat run). Any `FAIL:` line stops before anything is applied; fix the cause and do not skip the check.
4. Start or recreate the API only after step 3 succeeds.

## 8a. Edge (template)

Not used until the hosting is chosen. Files: `infrastructure/production/edge/`. Put `Caddyfile.template` on the host as `Caddyfile` next to a `global.caddy` (for example the ACME email), build the storefront and the staff site and place them in `storefront/` and `staff/` under one directory, set `STORE_HOST`, `STAFF_HOST`, `EDGE_CONFIG_DIR` and `WEB_ROOT`, and start it with both compose files (`docker compose -f <production template> -f <edge overlay> up -d edge`). Run `edge.test.sh` after changing the template. The template forwards only an allowlist of `/api` paths per host (see `docs/operations/hardening.md`); any other `/api` path answers 404 at the edge, so a new API prefix needs a change to the template and its test before a site can use it.

## 9. Backups and restore drill

Files: `infrastructure/backup/` (image, `backup.sh`, `run-backup.sh`, `restore-drill.sh`, overlay `compose.backup.template.yaml`, test `backup.test.sh`).

**Keys.** Generate each age key pair offline, on a trusted machine and never on the server: `age-keygen -o key.txt`. Keep the private keys offline with at least two holders. Put only the public key lines (`age1...`) in the file `AGE_RECIPIENTS_FILE` on the host. Whoever holds a private key can read every backup; if every private key is lost, every backup is unreadable. `backup.sh` refuses a recipients file that holds a private key.

**Backup.**

1. Build the image with `docker build -t <registry>/store-backup:<tag> infrastructure/backup`, scan it, pin it by digest and set `BACKUP_IMAGE`.
2. Set `BACKUP_DIR` (a host directory writable by user 1000), `AGE_RECIPIENTS_FILE`, `POSTGRES_DB`, `SECRETS_DIR` and the other variables the template requires. Optional: `BACKUP_KEEP_LAST=<n>` keeps only the newest n archives (the default 0 deletes nothing) and `BACKUP_UPLOAD_COMMAND` is a shell command that receives the archive path in `$BACKUP_FILE`.
3. `sh infrastructure/backup/run-backup.sh`. It writes `store-<database>-<UTC time>.tar.age` and a `.sha256` file into `BACKUP_DIR`, then runs the upload command. Exit 0 with a `WARNING` line means no upload command is set and the backup exists only on this host; exit 5 means the upload failed and the archive is still local.
4. The archive holds the database dump, both volumes, a manifest with SHA-256 hashes and the row count of every table. It is written as `.partial` and renamed when complete. While it runs, a plaintext copy sits in a `.work-*` directory (mode 700) inside `BACKUP_DIR`; it is removed on exit, and a leftover `.work-*` after a crash must be deleted by hand.
5. The upload command runs as the host user, who must be able to read the archive. Files are owned by the container user (1000) with mode 600, so run the job as that user or as root.

**Restore drill** (into a disposable database only; the script drops the `app` schema of its target and refuses to run without `DRILL_TARGET_IS_DISPOSABLE=yes`). Start a throwaway PostgreSQL from the template, then run the backup image with the restore script as entrypoint, mounting the archive, the private key as `/run/age-identity` and the superuser password as `/run/secrets/postgres_password`, on the throwaway project's `db` network, with `PGHOST=postgres`, `PGUSER`, `PGDATABASE` and `DRILL_TARGET_IS_DISPOSABLE=yes` set. `infrastructure/backup/backup.test.sh` contains a working command. It decrypts, checks the manifest, restores with `pg_restore --exit-on-error`, compares the row counts, and checks the hashes of the restored photos and receipts and opens one of each. It ends with `DRILL OK`. Row counts are taken right after the dump, so on a live database a `WARN` about differing counts can be rows written in between; a manifest or hash failure is always a real failure. Run it on the real system before launch and after every schema change.

**Test.** `bash infrastructure/backup/backup.test.sh` runs the whole chain on throwaway stacks (needs Docker and network access) and prints `ok` or `FAIL` per check.
