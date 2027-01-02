# AGENTS.md — E-commerce coding agent instructions

> **GLOBAL EDITION (this branch, owner change request 2026-12-29):** [release-global.md](docs/architecture/release-global.md) is the current design: JOD and USD, any country, Google sign-in and PayPal sandbox. It has nothing to do with the Kuwait store. Everything below about Kuwait, KWD or a single market is history of another edition.

> **CURRENT v1.5 RELEASE (owner-approved change request):** [Kuwait-only KWD manual wallet/WhatsApp operational design](docs/architecture/release-v1.5.md) supersedes conflicting historical Jordan/JOD/USD/Visa launch statements below. Stage 0 accepted by the owner on 2026-11-25 (see verification.md); earlier FAIL statements below are dated historical records. Stage 1 authorized 2026-11-25 and started (local environment setup only). Stage 1 accepted by the owner on 2026-11-26 (local, synthetic data only; see verification.md); Stage 2 not authorized. (Superseded 2026-11-26: Stage 2 authorized for local synthetic development, not started; see verification.md.) (Updated 2026-11-26: Stage 2 in progress; S2.1 accepted by the owner; S2.2 not authorized; see verification.md.) (Superseded 2026-11-28: S2.2 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-28: S2.2 in progress; step 1 (O1) implemented and tested locally; see verification.md.) (Updated 2026-11-29: S2.2 accepted by the owner; S2.3 not authorized; see verification.md.) (Superseded 2026-11-29: S2.3 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.3 accepted by the owner; S2.4 not authorized; see verification.md.) (Superseded 2026-11-29: S2.4 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.4 accepted by the owner; S2.5 not authorized; see verification.md.) (Superseded 2026-11-29: S2.5 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.5 accepted by the owner; S2.6 not authorized; see verification.md.) (Superseded 2026-11-29: S2.6 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.6 accepted by the owner; S2.7 not authorized; see verification.md.) (Superseded 2026-11-29: S2.7 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.7 accepted by the owner; S2.8 not authorized; see verification.md.) (Superseded 2026-11-29: S2.8 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.8 accepted by the owner; all Stage 2 units accepted; Stage 2 gate and Stage 3 not authorized; see verification.md.) (Updated 2026-11-30: Stage 2 accepted by the owner after the security review and fixes on `stage-2/security-fixes`; merge into `stage-2/data-model` and `main` and Stage 3 not authorized; see verification.md.) (Updated 2026-11-30: Stage 2 merged to `main` through PR #3, merge commit `4da13c4`; Stage 3 not authorized; see verification.md.) (Superseded 2026-11-30: Stage 3 authorized by the owner for local synthetic development; S3.1 in progress; see verification.md.)


**Primary requirements, technical details and test reference:** `ECOMMERCE_MASTER_REFERENCE.md` at the repository root. Read the relevant section for each feature; review the entire stage plan before planning the next stage or changing architecture.

## Project definition

An e-commerce store for Jordan and Kuwait with customer and administration interfaces, Arabic/English localization, physical products only, hosted Visa and Mastercard payments with 3D Secure, products, carts, inventory reservations, orders, payments, refunds, finance, promotions and audit logs. BD17-approved stack: React, TypeScript, NestJS, PostgreSQL, Prisma, Redis and Docker, with a modular monolith backend. CI/CD remains planned; unapproved ancillary choices and versions remain open. Historical definition; release one is Kuwait-only KWD with manual wallets per v1.5 (see the current-release instruction below).

## Mandatory implementation rules

1. Work stage by stage through stages 0–14 in the master. Present current-stage test results and obtain explicit owner approval before proceeding.
2. Before a substantial change, describe scope, engineering decisions, risks and proposed tests. Document a reason before changing previous agreements.
3. Write appropriate Unit, Integration, API, E2E, Security and Concurrency tests for each change, covering success, failure and boundary cases.
4. Actually run tests and report commands/results. Never claim an unexecuted test passed or conceal failed/unrun checks.
5. Secure defaults: server secrets in Secrets Manager, never React/Git; least privilege, encrypted transport, production/development isolation and dependency scanning.
6. Browser payment return is not confirmation: verify signed webhooks, provider status, amount, currency and order, with idempotency. Never handle card numbers or CVV.
7. Prevent overselling and duplicate deduction: a cart is not a reservation. At checkout use safe PostgreSQL warehouse reservations; deduct physical on-hand stock once on verified capture, never authorization alone. Supplier availability is neither reserved stock nor a warehouse deduction.
8. Enforce data and permissions on the backend. Ignore client prices, discounts, roles and payment assertions; prevent IDOR/BOLA.
9. Do not arbitrarily delete financial history. Archive and audit; exclude passwords, session tokens and card data from logs.
10. Never promise absolute security, permanent prevention of public-image copying, or detection of every VPN/client program.
11. Never test with real payment data. Use authorized provider sandbox access; penetration testing is limited to authorized environments.
12. Before a new stage: pass relevant lint/typecheck/tests and security review, resolve discovered Critical/High vulnerabilities, update documentation and obtain approval.

## End-of-stage report

```text
Stage:
Work completed:
Files changed:
Tests added:
Commands executed:
Results (Passed/Failed/Not run):
Security review and risks:
Database/migrations checked:
Known issues:
Acceptance gate: Pass/Fail
Approval required before next stage:
```

## First action

Start with Stage 0 — requirements analysis and architecture unless the owner explicitly authorizes another stage. Read its master section and define planning deliverables and acceptance criteria. Do not integrate real payments or deploy production before requirements approval.

## Approved Stage 0 revision guardrails — 2026-11-17

Follow B01–B08 in [the authoritative business baseline](ECOMMERCE_MASTER_REFERENCE.md#approved-business-baseline--2026-11-17): physical products only; external delivery company and structured delivery reports; Visa and Mastercard only; JOD for Jordan / KWD for Kuwait display and USD charging with immutable FX provenance and rounding; anonymous browsing/cart followed by Google or Apple authentication after cart confirmation and before checkout/payment; no voluntary returns or exchanges while preserving legally required remedies, payment error refunds and chargebacks; automated tax module deferred while legal tax obligations remain; hosting provider optional locally, warehouse address/location, contact phone and contact email required independently of hosting before warehouse fulfillment readiness; supplier dispatch requires its own validated origin/contact configuration.

Do not assume a fixed exchange rate or select a payment provider without merchant-specific evidence. Keep display, USD charge and settlement amounts distinct. Stage 0 remains FAIL pending design/operational decisions and owner acceptance. Work on docs/stage-0-revision; do not merge or start Stage 1 without owner approval. This revision authorizes documentation and documentation tests only: no application code, dependency installation or production configuration.

## Authorized hybrid Stage 0 revision — 2026-11-21

The owner requests Warehouse, Dropshipping and Hybrid fulfillment from the first release: multiple warehouses, multiple suppliers, multiple sources per variant without duplicate products, mixed-source orders and multiple shipments. This supersedes the single-pool proposal and mandatory merchant-owned warehouse interpretation of B08. Supplier-reported availability is not guaranteed reserved stock. Use PostgreSQL atomic reservations only for warehouse inventory; supplier commitments require their own confirmation, timeout, price and compensation workflows. Manual supplier operations are required; supplier API integrations are optional.

No owned physical warehouse, commercial registration or configured merchant account is required for local development or authorized sandbox testing with synthetic fixtures. Provider-issued sandbox access may still be needed. Production payments require applicable legal and provider approvals; production dispatch requires valid origin/contact data for each active source. Keep B01–B07 and B08's hosting independence, all currency/FX/security requirements and approval gates. Neither authorization/capture nor immediate capture capabilities may be assumed. Do not select a provider or a fixed exchange rate.

Update documentation and documentation tests only on `docs/stage-0-revision`. Successful checks authorize the requested reviewed documentation commit and push, not merge or Stage 1. Stage 0 remains FAIL pending operational decisions and explicit owner acceptance. See [hybrid baseline](ECOMMERCE_MASTER_REFERENCE.md#hybrid-release-baseline--2026-11-21) and [verification](docs/architecture/verification.md).

## Authorized Stage 0 v1.3 — 2026-11-22

Follow BD01–BD13 in [the v1.3 baseline](ECOMMERCE_MASTER_REFERENCE.md#stage-0-v13-business-decisions--2026-11-22). BD08 supersedes the former commitment-before-collection default: the owner selects conditional immediate capture before supplier confirmation and accepts the commercial risk. This is design authorization only, never provider capability evidence or permission to activate collection. Provider-specific validation, original-USD full/partial refunds, applicable legal approval and explicit activation authorization remain mandatory.

Domestic sources only for each market in release one. No voluntary customer cancellation, returns or exchanges; preserve mandatory legal rights, payment-error remedies, chargebacks and merchant-initiated unavailable-item resolution. Keep all other B/H baseline requirements unless expressly superseded. Technical repository documentation must be English; customer Arabic/English and RTL/LTR remain required.

Update documentation and documentation tests only on `docs/stage-0-revision`. After review and successful checks commit and push as requested; do not merge or start Stage 1. Stage 0 remains FAIL pending unresolved design decisions and explicit owner acceptance. Operational values may close at their stated integration/dispatch/production gates; do not invent values or require production registration locally.

## Authorized Stage 0 v1.4 — 2026-11-22

Preserve B01–B08, H01–H10 and BD01–BD13. Follow [BD14–BD18](ECOMMERCE_MASTER_REFERENCE.md#stage-0-v14-owner-decisions--2026-11-22): Finance handles authorized refunds; large refunds require additional Store Owner approval with configurable, unselected monetary thresholds and separate request/approval/execution grants. Internal approval must not delay legally required refunds beyond applicable deadlines.

Minimum-cost local development uses Ubuntu, free local tools where practical, Docker Engine and Docker Compose. No paid hosting, production environment, commercial provider subscription or production merchant account is required for Stage 1 local work. Initial catalog is fewer than 100 products; this sets no traffic, concurrency, uptime or capacity target. React, TypeScript, NestJS, PostgreSQL, Prisma, Redis and Docker and the modular monolith are approved; versions await Stage 1 compatibility review. Keep storefront/admin logically separated with backend authorization.

Plan isolated PostgreSQL/Redis networks, persistent PostgreSQL storage and an approved backup/restore strategy, minimal port exposure, synthetic fixtures, secret exclusion from Git/images, and review Docker socket access, privileges, mounts, image provenance and development configuration. Production Secrets Manager and other later production controls remain mandatory at their readiness gates; local development does not require paid services.

The owner wants to understand every implementation decision: use the [Stage 1 learning checklist](docs/architecture/stage-plan.md#stage-1-learning-checklist--v14), explaining purpose, tradeoffs, file changes, test expectations and actual results after each later authorized step. This revision documents the checklist only. No application code, dependencies, infrastructure, migrations, merge or Stage 1 execution. After successful documentation checks and review, commit/push docs/stage-0-revision as requested. Stage 0 acceptance remains pending (FAIL); only explicit owner approval can open Stage 1.


## Stage 0 v1.5 current-release agent instruction

The owner approved the [Kuwait manual-wallet/WhatsApp change request](docs/architecture/release-v1.5.md) on 2026-11-23 as the **current release-one design**. This takes precedence over all older active launch instructions in this file. Kuwait only; KWD for prices and manual wallet receipts/refunds; no USD charge, JOD display or release-one Visa/Mastercard/3DS. Preserve future card/market extensibility. Customer-created saved order and temporary stock hold precede a prepared Finance WhatsApp link; **customer manually presses Send**. The public order reference is short, random and non-sequential; the prefilled text omits personal, wallet and secret data and is never authoritative (Finance relies on the recorded order and the verified phone). Finance manually matches receipt and verifies wallet funds before Sales dashboard handoff; optional staff-initiated WhatsApp message to a separate Sales number. Amount mismatch (CR11): overpayment proceeds with the excess refunded; underpayment gets a default 24-hour settlement window, then cancellation, full refund of the received amount and hold release. Sign in with Google, Apple or phone; verified phone OTP is mandatory for every customer. Pickup or Kuwait delivery; the carrier serves all Kuwait areas and charges a symbolic, variable delivery fee capped at 2 KWD per shipment by contract; no amount is shown to the customer, who pays it to the carrier on receipt (outside store finances: no delivery revenue or expense). Supplier operations (2026-11-25): Sales runs a manual, non-binding supplier check before payment in parallel with the transfer and obtains final confirmation after PAID_VERIFIED; suppliers deliver to the store, which ships under its own name; suppliers receive no customer data. Follow-ups (2026-11-25): several transfers within the settlement window are summed; a transfer after cancellation is fully refunded and never revives the order; after a failed repeat delivery the products amount is fully refunded and any carrier return fee is a store expense. Store all state/audit and proper KWD refund/profit journals. No app implementation, merge or Stage 1 authorization. (Superseded 2026-11-25: Stage 1 authorized for local Ubuntu + Docker Compose with synthetic data only; no live providers, paid hosting or merge to main.)
