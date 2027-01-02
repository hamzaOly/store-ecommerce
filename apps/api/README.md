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

## Staff sign-in and MFA (Stage 3, S3.5)

`src/staff` serves `/staff/auth`, `/staff/invites` and `/staff/accounts`.

- **Sign-in:** login name, password and a TOTP code (or one recovery code) in one request. Any failure returns `401 sign_in_failed`.
- **Pause:** 5 failures within 15 minutes pause the account for 15 minutes.
- **Accounts:** a Store Owner creates accounts and resets them. This needs a TOTP step-up (`POST /staff/auth/step-up`) within the last 15 minutes. Nobody resets their own account.
- **Invites:** an invite is valid for 24 hours.
  1. `POST /staff/invites/start` returns the TOTP secret and an `otpauth://` URI.
  2. `POST /staff/invites/complete` sets the password and returns 10 recovery codes once.

### Break-glass: first or last Store Owner

Only for an operator on the server; it uses the `store_migrator` secret.

1. Issue an invite for the login name. This creates the staff account if needed, revokes its credential and open invites, and prints the token once:

   ```sh
   docker compose --profile tools run --rm --no-deps api node scripts/staff-invite.ts owner.name
   ```

2. Only for a new Store Owner, grant the role as `store_migrator`. `<founder>` is another staff user: a user cannot grant a role to themselves.

   ```sql
   INSERT INTO app.user_roles (user_id, role_id, granted_by) VALUES ('<user id>', '<STORE_OWNER role id>', '<founder>');
   ```

3. The owner completes the invite in the staff UI (Stage 9), or with `POST /staff/invites/start` and `POST /staff/invites/complete`.

Every break-glass invite records a `staff.break_glass_invite` security event with severity `HIGH`.

### Local dev logins (owner, Finance, Sales)

Local development only. Run from the repo root with `postgres` and `app` up.

```sh
infrastructure/dev/staff-login.sh setup owner
infrastructure/dev/staff-login.sh qr owner
infrastructure/dev/staff-login.sh code owner
```

- **setup:** creates `dev.owner` once and saves login, password, TOTP secret and recovery codes to `~/.store-world/dev.owner.env` (folder 700, file 600, outside the repo). If the account already has an active credential it changes nothing and uses no invite request.
- **qr:** shows the TOTP secret as a QR code (needs `qrencode`) or as a setup key, to add once to an authenticator app.
- **code:** prints the current 6-digit code from the saved secret, when the phone is not at hand.
- **rotate:** replaces the password and TOTP secret and saves the new ones. Only this revokes the old credential.
- `dev-staff.ts` itself keeps an active credential unless `--rotate` is passed, and `--format=env` writes the saved-file format. It still refuses `NODE_ENV=production`.
- Sign-in rules do not change: password and TOTP on every sign-in, the 5-failure pause, and the staff session (30 minutes idle, 8 hours at most).

## Staff permissions (Stage 3, S3.6)

- **Where the matrix lives:** the owner-approved matrix (2026-11-30) is seeded in `role_family_permissions`, and `store_app` can only read it. Permissions come from the active roles of an active staff user.
- **Protecting a route:** add `@UseGuards(StaffSessionGuard, PermissionGuard)` with `@Requires(...)` (all codes) or `@RequiresAny(...)` (one code). A unit test fails if a staff route other than sign-in, invites and the caller's own session routes has no rule.
- **Step-up:** `payments:verify`, `refunds:*` approval and execution, `prices:edit`, `config:edit` and `staff:manage` also need a TOTP step-up within 15 minutes.
- **Out of scope:** an order outside the caller's scope returns the same `404 not_found` as an unknown id.
- **Contact data:** `GET /staff/orders/:id/contact` writes an `audit_logs` row for every view.
- **Finance and Sales:** one user cannot hold both roles; the database refuses the second grant.

## Network rate limits (Stage 3, S3.7)

- **Where counters live:** Redis, as the `store_app` ACL user, with the password in the `redis_app_password` secret. Keys are `rl:<bucket>:<network fingerprint>`; the raw address is never stored.
- **Buckets:** decided by the owner on 2026-12-01 and listed in `src/ratelimit/rate-limits.ts`. A route uses the global bucket unless it has `@RateLimit(...)`. A unit test checks every route against the decision.
- **Over the limit:** `429 {"error":"rate_limited"}` with `Retry-After`.
- **Redis unavailable:** the sign-in, invite and verification buckets return `503 {"error":"unavailable"}`; the global bucket lets the request through and logs a warning.
- **Tests:** tests that build `AppModule` replace the store with `MemoryRateLimitStore` from `test/support`. `test/db/rate-limits.db-spec.ts` uses the real Redis.

## Password check concurrency (Stage 3, SR2)

- **Gate:** `PasswordGate` (`src/staff/password-gate.ts`) lets 4 argon2 checks or hashes run at once per process and queues 32 more; a full queue returns `503 {"error":"try_later"}`. Values are the owner's decision of 2026-12-01.
- **Sign-in order:** read the account, check the password through the gate with no transaction open, then lock the account, check the pause, re-read the credential and check the second factor in one transaction. A credential or status change in between fails the sign-in.

## Public catalog API (Stage 4, S4.2)

| Route | Returns |
|---|---|
| `GET /catalog/categories` | Live categories (the category and all its ancestors active): `slug`, `parentSlug`, `nameAr`, `nameEn` |
| `GET /catalog/products?q=&category=&sort=&page=` | 24 cards per page: `slug`, names, the lowest current price in fils (`priceFils`), and `available`. `sort` is `newest` (default), `price_asc` or `price_desc`. `category` includes subcategories. `q` searches names and descriptions after `app.search_normalize`. `total` counts the matches; a page past the end returns no items and `total: 0` |
| `GET /catalog/products/:slug` | Names, descriptions, category and variants (`id`, `attributes`, `priceFils`, `available`); otherwise `404 not_found` |

**Rules:**
- A product is listed only if it and its category tree are active and it has at least one active variant with a current price in the requested currency (JOD by default).
- `available` is true for a warehouse variant with free stock at an active location of an active warehouse, and for a supplier variant with an active offer from an active supplier. A hybrid variant needs either.
- The API never returns stock counts, SKUs, fulfilment modes, suppliers or lead times.
- Unknown query parameters, repeated parameters and out-of-range values return `400 invalid_request`.

## Cart API (Stage 4, S4.4)

| Route | Effect |
|---|---|
| `GET /cart` | The caller's cart: lines with names, attributes, quantity, current unit price, line total and `purchasable`, the products `subtotalFils` and `itemCount` |
| `PUT /cart/items/:variantId` with `{"quantity": n}` | Sets the quantity (0 removes the line). Changes need the allowed `Origin` and JSON, like every other change |
| `DELETE /cart/items/:variantId` | Removes the line |

**Owner of the cart:**
- Without a customer session, the cart belongs to the `__Host-store_cart` cookie (random, stored as SHA-256, 30 days and extended on change).
- With a customer session, the cart belongs to the user.
- When both are present, the anonymous cart is merged into the user's cart, then deleted, and the cookie is cleared.

**Refusals:**
- `409 unavailable` for unknown or unpurchasable variants;
- `409 quantity_unavailable` above free stock for warehouse-only variants (no number given);
- `409 cart_full` above 50 lines;
- `400 invalid_request` for bad input or any field other than `quantity`.
