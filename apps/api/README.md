# Store API

NestJS 12 (ESM) application for the Store release-one backend. Local synthetic development only; see the repository root `AGENTS.md`, `docs/architecture/release-v1.5.md` and `docs/architecture/verification.md`.

Commands run inside the toolchain container from the repository root, for example:

```bash
docker compose --profile tools run --rm --no-deps api npm test
```

Dependency installation needs the tooling override (`-f compose.yaml -f compose.tooling.yaml`). Versions are pinned exactly (`.npmrc` `save-exact=true`) and the lockfile is committed.

## Database migrations

- Apply: `npm run db:deploy`; drift check through the shadow database: `npm run db:check`; privilege tests as `store_app`: `npm run test:db`.
- `npm run db:deploy` first runs `npm run db:verify-migrations`, which compares each `migration.sql` SHA-256 with `prisma/migration-checksums.txt` and with `app._prisma_migrations` (as `store_migrator`); any mismatch stops the deploy.
- Every new migration adds one line `<migration_name> <sha256>` at the end of `prisma/migration-checksums.txt` in the same commit; existing lines are never changed.
- Applied migrations are never edited; every change is a new migration.
- Do not use `prisma migrate reset` or `prisma migrate dev`: `store_migrator` has no `CREATE` on the database, so a reset drops schema `app` and cannot recreate it. Reset a local synthetic database with `infrastructure/postgres/reset-app-schema.sh <compose-project>` from the repository root.

## Runtime container

The `app` service (profile `app`) runs the built API as the non-root `node` user with only the `pg_app_password` secret, on the internal `db` network, with no published port and a read-only root and source mount:

```bash
docker compose --profile tools run --rm --no-deps api npm run -s build
docker compose --profile app up -d app
docker compose --profile tools run --rm --no-deps api node -e "fetch('http://app:3000/health').then(async r => console.log(r.status, await r.text()))"
```

- Database access goes through `PrismaService` (user `store_app`, schema `app`). Any work that needs an actor runs in `ActorContext.run(actor, work)`, which sets `app.actor_id` for that transaction only.
- Raw SQL uses Prisma tagged templates only; `$queryRawUnsafe` and `$executeRawUnsafe` are refused by a unit test.
- After a change to `prisma/schema.prisma`, run `npm run -s prisma:generate`: the generated client in `src/generated` is not committed.

## Field encryption and keyed hashes

`CryptoModule` loads three keyrings at startup and refuses to start if any is missing or invalid: `FIELD_ENCRYPTION_KEYS_FILE` (AES-256-GCM for phone, address, delivery location and payee ciphertext), `PHONE_INDEX_KEYS_FILE` (phone blind index) and `OTP_HASH_KEYS_FILE` (OTP code hash), defaulting to `/run/secrets/<name>`. Convert `Buffer` values with `new Uint8Array(value)` when passing them to Prisma `Bytes` fields. Set verification and event times from the database clock: Prisma fills `@default(now())` columns such as `created_at` from the application clock.

## Customer identity (Stage 3, S3.3)

`src/identity` holds the customer sign-in services. They have no HTTP endpoints yet; S3.4 adds them with sessions.

- `CustomerIdentityService.signInWithPhone` and `requestSignInCode`: phone OTP sign-in. A new verified number creates a customer.
- `signInWithSocial`: Google or Apple ID token verification against a local JWKS file (`IDENTITY_JWKS_FILE`) and client ids (`GOOGLE_CLIENT_ID`, `APPLE_CLIENT_ID`). A provider without both is disabled. No network call is made.
- `requestPhoneVerifyCode` and `verifyPhone`: add a verified phone to a signed-in customer.
- OTP values (owner decision, 2026-11-30) are in `src/identity/otp-policy.ts`. Limits are checked in the database, so they hold across restarts.
- `FakeOtpSender` is the only sender in Stage 3. It keeps messages in memory and never logs them.

Security events from these flows never contain a phone number, code, token or nonce.

## Customer sessions (Stage 3, S3.4)

`src/auth` serves the customer endpoints under `/auth` and manages sessions.

- Session cookie `__Host-store_session`: customer, 30 days absolute and 7 days idle. The staff cookie `__Host-store_staff` (8 hours, 30 minutes idle) is used from S3.5.
- Every `POST`, `PUT`, `PATCH` and `DELETE` needs an `Origin` listed in `ALLOWED_ORIGINS` (comma-separated) and `Content-Type: application/json`. Without `ALLOWED_ORIGINS`, these requests are refused.
- Social sign-in: call `POST /auth/social/nonce`, pass the returned hash as the provider nonce, then send the ID token to `POST /auth/social/google` or `/auth/social/apple`.
- Secure cookies need HTTPS in a browser, except on `localhost`.
