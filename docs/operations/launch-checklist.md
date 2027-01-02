# Launch checklist: what needs the owner or the client

> This list was written for the Kuwait store. For the global edition, start with the [open items](../architecture/release-global.md#open-before-launch) and skip the Kuwait lines below.

Nothing below was decided or activated by Claude. Each line is blocked until a person provides the item. Items marked **legal** or **money** are never decided by the tooling.

## Business and legal

- [ ] **legal** Kuwait legal review of the delivery fee wording, terms, privacy and consent texts.
- [ ] **legal** Refund limits, the large-refund threshold and legal deadlines.
- [ ] **legal** Two-year audit retention and personal data retention.
- [ ] **legal** Redis licence review (AGPL and source-available modules were disabled; the server licence itself needs a decision).
- [ ] **money** The client's real Finance WhatsApp number (the local one is a test number) and the Sales number.
- [ ] **money** Wallet accounts and payee details, entered by the Store Owner through the app.
- [ ] **money** Delivery fee policy and supplier payables, deposits and credits.
- [ ] Supplier service levels and the supplier exception contact list.
- [ ] Stage 3 open decisions: account merge on a verified phone, relinking Google or Apple, site banner wording.

## Providers and accounts

- [ ] OTP and SMS vendor, with spend limits and a country allowlist (Kuwait), and a real `OTP_SENDER` implementation.
- [ ] Finance email address and a real email provider (sender domain with SPF, DKIM, DMARC).
- [ ] Google and Apple sign-in accounts (Apple's paid programme is a financial decision).
- [ ] Domain name, DNS and TLS certificates.

## Hosting and security

- [ ] Hosting choice, region and cost approval.
- [ ] Secrets manager and rotation owners for the three keyrings and the database and Redis passwords.
- [ ] Edge security headers, HSTS, WAF and rate limits at the edge (see `hardening.md`). The template and its tests exist (`infrastructure/production/edge/`); this stays open until the real host, certificates, final HSTS values, WAF and rate limits are set.
- [ ] Host settings: `vm.overcommit_memory=1`, `CLIENT_IP_HEADER=x-store-client-ip` in the API environment (checked by `scripts/ops-preflight.ts`), firewall, private networks for PostgreSQL and Redis.
- [ ] Product photos use a Docker volume on the production host (`IMAGE_STORE_DIR`), separate from the payment evidence volume; both are in the encrypted off-site backup and covered by the restore drill (owner decision 2026-12-09).
- [ ] Mount a separate private volume for `EVIDENCE_STORE_DIR` in the production `app` service and confirm a receipt upload works (the local stack mounts its own `evidence-store` volume on `/home/node/evidence`).
- [ ] Production image built from `apps/api/Dockerfile`, scanned (Grype), pinned by digest, for both the `runtime` image and the `migrate` image (runbook section 8). Scanned 2026-12-10 (also the backup image) and rescanned after the image hardening: see `verification.md`. Rescan of 2026-12-12 (Critical and High): `runtime` 0 and 57, `migrate` 0 and 57, backup 1 and 90, all without a fix at Debian. No Critical or High finding with a fix remains in `runtime`, `migrate` or the backup image (the `migrate` image has no npm since 2026-12-12); it stays open until the owner accepts the remaining `wont-fix` findings and the images are pinned by digest from the real registry.
- [ ] Confirm `DEV_FIXED_OTP` is not set in production (local testing only; the app refuses to start with it when `NODE_ENV=production`). Checked by `scripts/ops-preflight.ts` (runbook section 7).
- [ ] Confirm `DEV_SKIP_STEP_UP` is not set in production (local testing only; it turns off the step-up code, and the app refuses to start with it when `NODE_ENV=production`). Checked by `scripts/ops-preflight.ts` (runbook section 7).
- [ ] Confirm `DEV_RATE_LIMIT_SCALE` is not set in production (local testing only; it multiplies the traffic limits, and the app refuses to start with it when `NODE_ENV=production`). Checked by `scripts/ops-preflight.ts` (runbook section 7).
- [ ] PostgreSQL with `scram-sha-256` only, TLS, encrypted off-site backups, and a tested restore on the real system. Scripts: runbook section 9.
- [ ] Backup decisions: age key pairs generated offline with at least two private-key holders, the schedule, the retention (`BACKUP_KEEP_LAST`), the off-site upload command, and a restore drill on the real system with a real archive (runbook section 9).
- [ ] Independent penetration test (Stage 13 recorded it as not run).
- [ ] Staging regression on a real host (Stage 13 used the local disposable stack).
- [ ] Manual screen reader testing of the storefront and the staff screens.
- [ ] Owner review of every Arabic text in the app and the staff screens.

## Operations

- [ ] Runbooks in `runbooks.md` reviewed and every `<owner decides>` filled in.
- [ ] On-call roster, alert destinations and incident contacts.
- [ ] Real staff accounts created through the invite flow, with the roles the owner chooses.
- [ ] Create the first store owner and its first location grant with `apps/api/scripts/ops-bootstrap-owner.ts` (runbook section 6), run once by a person with host access; every later owner and grant goes through the staff screen. Confirm the run is recorded (audit row and the two HIGH security events).
- [ ] Product catalog, prices, costs and stock loaded by the owner (not synthetic).
- [ ] Explicit production approval from the owner, recorded in `verification.md`.
