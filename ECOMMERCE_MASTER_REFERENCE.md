# E-commerce project master reference

> **GLOBAL EDITION (this branch, owner change request 2026-12-29):** [release-global.md](docs/architecture/release-global.md) is the current design: JOD and USD, any country, Google sign-in and PayPal sandbox. It has nothing to do with the Kuwait store. Everything below about Kuwait, KWD or a single market is history of another edition.

> **CURRENT v1.5 RELEASE (owner-approved change request):** [Kuwait-only KWD manual wallet/WhatsApp operational design](docs/architecture/release-v1.5.md) supersedes conflicting historical Jordan/JOD/USD/Visa launch statements below. Stage 0 accepted by the owner on 2026-11-25 (see verification.md); earlier FAIL statements below are dated historical records. Stage 1 authorized 2026-11-25 and started (local environment setup only). Stage 1 accepted by the owner on 2026-11-26 (local, synthetic data only; see verification.md); Stage 2 not authorized. (Superseded 2026-11-26: Stage 2 authorized for local synthetic development, not started; see verification.md.) (Updated 2026-11-26: Stage 2 in progress; S2.1 accepted by the owner; S2.2 not authorized; see verification.md.) (Superseded 2026-11-28: S2.2 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-28: S2.2 in progress; step 1 (O1) implemented and tested locally; see verification.md.) (Updated 2026-11-29: S2.2 accepted by the owner; S2.3 not authorized; see verification.md.) (Superseded 2026-11-29: S2.3 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.3 accepted by the owner; S2.4 not authorized; see verification.md.) (Superseded 2026-11-29: S2.4 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.4 accepted by the owner; S2.5 not authorized; see verification.md.) (Superseded 2026-11-29: S2.5 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.5 accepted by the owner; S2.6 not authorized; see verification.md.) (Superseded 2026-11-29: S2.6 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.6 accepted by the owner; S2.7 not authorized; see verification.md.) (Superseded 2026-11-29: S2.7 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.7 accepted by the owner; S2.8 not authorized; see verification.md.) (Superseded 2026-11-29: S2.8 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.8 accepted by the owner; all Stage 2 units accepted; Stage 2 gate and Stage 3 not authorized; see verification.md.) (Updated 2026-11-30: Stage 2 accepted by the owner after the security review and fixes on `stage-2/security-fixes`; merge into `stage-2/data-model` and `main` and Stage 3 not authorized; see verification.md.) (Updated 2026-11-30: Stage 2 merged to `main` through PR #3, merge commit `4da13c4`; Stage 3 not authorized; see verification.md.) (Superseded 2026-11-30: Stage 3 authorized by the owner for local synthetic development; S3.1 in progress; see verification.md.)


**Version:** 1.5
**Reference date:** 2026-11-22 (Asia/Amman)
**Target markets:** Jordan and Kuwait (historical baseline; release one is Kuwait only per v1.5)
**Status:** Preliminary architecture and execution plan; no business application implemented or tested.
**Purpose:** Authoritative reference for the owner and coding agents in VS Code, including OpenAI Codex.
**Documentation language:** English. Customer interfaces retain Arabic RTL and English LTR.

This reference preserves original requirements and the 15-stage plan (0–14), agent conduct, tests and approval gates. Never claim an unexecuted test passed or promise 100% security. Later explicit owner decisions supersede conflicting earlier proposals; BD01–BD13 retain their v1.3 authority and BD14–BD18 extend them in v1.4.

## A. Mandatory agent contract

1. Read this reference before work; respect newer explicit user decisions.
2. Implement only the authorized stage. Deliver test evidence and remaining risks, then wait for owner approval before the next stage.
3. Add appropriate Unit, Integration, API, E2E, Security and Concurrency tests; cover success, failure and retries.
4. Report actual commands and results. Never skip or hide failures; explain unrun tests.
5. No secrets in frontend/repository, real cards or real customer fixtures. Apply least privilege.
6. Prioritize idempotent financial and stock operations, safe transactions, no duplicate charges/deductions or overselling.
7. Verify every price, discount, role, identifier and payment assertion server-side against its authoritative source.
8. Explain realistic security limits. No guarantee against all breaches, copying public images, every VPN or client program.
9. Use reviewed explicit migrations; preserve historical orders/payments/costs and avoid unsolicited destructive deletion.
10. Before major changes describe scope, affected files, risks, tests and acceptance. Explain architectural changes and obtain approval when they conflict with agreements.
11. End-stage report: Summary / Files Changed / Commands Executed / Test Results / Security Review / Known Issues / Next Stage / Approval Required.
12. No real financial operations in testing. Use authorized provider sandbox access; penetration tests only against owned/authorized environments.
13. Keep financial evidence auditable; no secrets, card numbers or session tokens in logs; govern changes to sensitive audit records.
14. Stage 0 first: approve requirements, diagrams and payment design before commercial implementation or production integration.

### Common stage acceptance gate

| Check | Acceptance condition |
|---|---|
| Requirements | Clear and within stage scope |
| Code review | Passed |
| Format / Lint / Typecheck | Passed |
| Unit / Integration / API | Appropriate tests passed |
| E2E / Concurrency / Security | Risk-appropriate tests passed |
| Database | Changed migrations, constraints and transactions tested |
| Evidence | Actual commands and results documented |
| Critical / High issues | No discovered unresolved Critical/High findings |
| Documentation | Updated |
| Owner approval | Explicit before transition |

Failure repair: Failed Test → Document Issue → Root Cause → Fix → Regression Test → Rerun Relevant Tests → Review → Approve.

## Approved business baseline — 2026-11-17

These owner-approved decisions supersede the earlier draft. Technical proposals and remaining operational details still require review. Stage 0 acceptance remains **FAIL**; Stage 1 is not authorized.

| ID | Approved requirement |
|---|---|
| B01 | Physical products only; no digital goods or services. |
| B02 | External delivery company; generate structured delivery reports with controlled staff access. Carrier API integration is not required by this decision. |
| B03 | Visa and Mastercard only through a hosted payment page with 3D Secure. Other card brands and wallet payment methods are outside scope. |
| B04 | Display JOD for Jordan and KWD for Kuwait; charge USD. Preserve display currency and amount, exchange rate and source, exchange rate timestamp, USD payment amount, and currency conversion and rounding rules. Do not assume a fixed exchange rate. |
| B05 | Browse and prepare an anonymous cart before authentication. After cart confirmation require Google or Apple authentication before checkout/payment; no anonymous checkout payment. |
| B06 | No voluntary returns or exchanges. Preserve legally required remedies, payment error refunds and chargeback handling; do not present this policy as a waiver of legal rights. |
| B07 | Automated tax module deferred. Legal tax obligations remain; resolve applicable invoicing, tax treatment and approved manual handling before taking payments. |
| B08 | Hosting provider selection is optional during local development. Warehouse configuration includes warehouse address/location, contact phone and contact email independently of hosting. Actual operational values are required before active warehouse fulfillment readiness; synthetic values suffice locally. The 2026-11-21 hybrid revision below clarifies that owning a warehouse is optional. |

Warehouse information describes the physical dispatch operation, not the server location. Multiple warehouses and supplier sources are required from release one; actual source count/capacity and routing weights remain open; BD03 selects configurable rules. The former single stock pool proposal is superseded. No production hosting selection is needed to record warehouse requirements.

---

## B. Mission and approved requirements

### Objective

Build customer and administration interfaces for physical products only in Jordan/Kuwait, with Visa and Mastercard only, a simple suitable visual design and Arabic/English support.

### Required modules

- Catalog, products, categories, search, filters, images and variants.
- Cart with backend validation of product_id, variant_id, quantity and authoritative price.
- Temporary warehouse reservation at checkout and once-only sale on verified capture. Supplier availability, confirmation and purchase orders use a separate path without warehouse deductions.
- Session verification and proportionate fraud controls without surveillance or claims to inspect all client programs.
- External hosted Visa/Mastercard with 3D Secure; browser return is never proof of payment.
- Product, order, inventory, staff and permission management.
- Audit sensitive product creation/edit/archive, stock hold/release, sale/cancellation/refund, permissions and login attempts.
- Finance: cost, display/selling price, discount, payment/shipping fees, expected/actual profit and reports.
- Promotions, coupons and time/category/country eligibility.
- Technical/security review and appropriate tests for every change.

### Practical interpretation of original security requests

- Environment isolation: separate Development/Staging/Production and use Secrets Manager; no React/Git secrets. A local .env is not inherently unsafe; disclosure is the risk.
- Encrypted SQL: parameterized queries/ORM, TLS and risk-based encryption at rest; encrypting query text does not prevent injection.
- Three-domain authentication: EMV 3-D Secure through bank/provider; OTP is not required for every transaction.
- Protect content, links and sessions: private storage and expiring links protect private files; a displayed public image can still be saved. Protect session secrets.
- Mandatory session recording: server checkout records and relevant payment events; screen/click recording requires privacy assessment and consent and is not default.
- External programs/VPN: a normal website cannot enumerate/close all programs or detect every VPN; use proportionate risk signals and step-up verification.
- Security 100/100: target strong controls and continuous verification against established standards without promising zero vulnerabilities.

<a id="c-proposed-architecture-and-technologies"></a>

## C. Approved core stack and remaining technology proposals

| Area | Technology / decision status | Purpose |
|---|---|---|
| Customer Frontend | React + TypeScript | Customer interface |
| Admin Frontend | React + TypeScript | Staff interface |
| UI | Tailwind CSS | Responsive design |
| Backend | NestJS + TypeScript | API and domain rules |
| Database | PostgreSQL | ACID transactions and constraints |
| ORM | Prisma | Structured access; avoid unsafe raw SQL |
| Cache / Rate Limits | Redis | Cache and designed request limits |
| Auth | Google / Apple + secure server-side sessions | Anonymous cart first; authenticate after confirmation and before checkout/payment; separate staff grants |
| Payments | External provider eligible for Jordan/Kuwait; MyFatoorah is a candidate for investigation only | Hosted USD Visa/Mastercard; no provider selected |
| Card Verification | EMV 3-D Secure | Bank/cardholder verification |
| Files | Private Object Storage | Private documents and images |
| Tests | Vitest + Supertest + Playwright | Unit, integration, API and E2E |
| Security | OWASP ZAP + Semgrep + dependency scans | Security checks |
| Infrastructure | Approved Ubuntu + Docker Engine + Docker Compose locally; managed cloud unselected for later deployment | Minimum-cost local isolation; no paid hosting prerequisite |
| CI/CD | GitHub Actions | Test/deployment gates |

BD17 approves React, TypeScript, NestJS, PostgreSQL, Prisma, Redis and Docker with the modular monolith; BD18 approves Ubuntu with Docker Engine and Docker Compose locally. Other listed tools remain proposals; dependency versions await Stage 1 compatibility review. Overall Stage 0 acceptance is still pending. Before provider selection validate merchant-specific legal/commercial country, currency, 3DS and fee support. Historical candidate references are not current capability evidence.

```text
Internet → CDN/WAF → Customer Frontend + Admin Frontend
                         ↓
                    Protected API
                         ↓
                   Backend Services
                  /      |      \
     Private PostgreSQL Redis Private File Storage
                         ↓
                   Payment Service
                         ↓
                 Hosted Payment Gateway
                         ↓
                 Visa / Mastercard / Bank
                         ↓
                    EMV 3-D Secure
```

Customer pages: home, categories, products, search, product detail, cart, account, checkout, payment, orders, invoices and offers.
Admin pages: dashboard, products, inventory, orders, customers, staff/permissions, finance, promotions, reports, audit, security and settings. Hiding the admin URL is insufficient; backend authorization applies to every endpoint.

### Language, currency and design

- Arabic RTL and English LTR; mobile-first responsive design, WCAG 2.2 AA target.
- Proposed colors: warm white #FAFAF7, dark green #176B55, muted gold #C6A66B, dark text #242424, light gray #ECEDE9.
- Display JOD for Jordan / KWD for Kuwait (3 decimals); charge USD (2 decimals). Preserve display currency and amount, exchange rate and source, exchange rate timestamp, USD payment amount, conversion and rounding rules. Do not assume a fixed exchange rate.
- Never use float for money. Use NUMERIC/DECIMAL or reviewed integer minor units and validate provider currency rules.

## D. Execution plan: 15 independent stages (0–14)

### Stage 0 — Requirements analysis and architectural design

Goal: approve product, market, currency, shipping, cancellation/remedy and staff scope. Version 1.4 records BD14–BD18 and a Stage 1 learning plan without executing it. Deliver use cases, multi-source domain model/ERD, supplier/reservation/payment and failure flows, API boundaries, threat/privacy model and payment selection/evidence gates. Version 1.3 adds BD01–BD13 including conditional payment before supplier confirmation; no implemented/provider-approved capability is implied. Commercial registration/production activation are not local-development gates. Tests: documentary contradictions, states/failures/network loss, privacy and provider feasibility review. Acceptance: explicit approval of requirements, diagrams, risks, technology and conditional design; operational values close at stated later gates.

### Stage 1 — Secure environment and isolation

BD15/BD18 select minimum-cost Ubuntu local development with Docker Engine and Docker Compose, free tools where practical and no paid hosting, production environment, subscription or production merchant account prerequisite. Follow the Stage 1 learning checklist in stage-plan.md only after explicit authorization. Plan isolated DB/Redis networks, persistent PostgreSQL storage, approved backup/restore, no unnecessary DB/Redis publication, secret exclusion from Git/images and socket/privilege/mount/image/configuration review. Production controls below apply when those environments are separately authorized. Local development first without mandatory hosting selection. Isolate approved Development/Staging/Production; private production DB, Secrets Manager, WAF/HTTPS/HSTS, non-root Docker, least privilege, private PostgreSQL/Redis networks, encrypted backup, monitoring and dependency/container scans. Test public reachability denial, frontend/Git secret absence, port restrictions, TLS, privilege limits and backup restoration. Acceptance: resolve discovered Critical/High findings.

### Stage 2 — Database and SQL security

Core logical tables:

```text
users, external_identities, roles, permissions, user_sessions
categories, products, product_variants, product_images
suppliers, warehouses, inventory_locations, inventory
supplier_product_offers, supplier_availability, supplier_purchase_orders
supplier_purchase_order_items, supplier_confirmations, supplier_costs
fulfillment_allocations, order_fulfillment_groups, stock_reservations, stock_movements
shipments, shipment_items, tracking_events, supplier_failures, supplier_cancellations
carts, cart_items, checkout_sessions, orders, order_items, fx_quotes
payments, payment_operations (only for verified capabilities), refunds, promotions, coupons
product_costs, financial_transactions, delivery_reports, audit_logs, security_events
```

Use Prisma/parameterized queries, TLS, AES-256-GCM for sensitive fields when warranted, Google/Apple customer identities, Argon2id for any approved staff passwords, reviewed migrations, FK/UNIQUE/CHECK constraints, access controls and redacted SQL errors. No undocumented financial edits. Test injection, invalid IDs, relations, COMMIT/ROLLBACK, concurrency, deduplication, encryption and authorization. Acceptance: transactional/constraint integrity and security review.

### Stage 3 — Identity, sessions and permissions

Customer plus Store Owner / Super Admin, Product Management, Warehouse Operations, Supplier Operations, Order Management, Finance, Security and Audit (BD06). Google or Apple after cart confirmation and before checkout/payment. Secure HttpOnly/Secure/SameSite cookies, CSRF where applicable, staff MFA (prefer passkey/TOTP), login limits, revocation, sensitive-action reauthentication, IDOR/BOLA prevention. Test unauthenticated access, other-user orders, expiry/rotation, MFA, brute force, staff password recovery and API role tampering. Acceptance: all critical identity/permission tests pass.

### Stage 4 — Customer interface

Arabic/English, RTL/LTR, catalog/search/filter, optimized cards/images, clear cart, staged checkout and appropriate display currency, responsive/accessibility design. Test target devices, directions, search/filter, keyboard/WCAG, performance and components. Acceptance: browse-to-cart works on target devices. Use clearly marked fixtures before live checkout gates.

### Stage 5 — Products and inventory

CRUD with archive instead of deletion of referenced products; secure uploads, variants, cost/selling price and movement history. Warehouse-only Available Stock = Stock On Hand - Reserved Stock (10 on hand, 3 reserved, 7 available). Supplier offers/availability remain separate. Test invalid/negative data, invalid images, edit authorization, concurrent updates and movement evidence. Acceptance: balances match movements.

### Stage 6 — Cart and temporary reservation

Backend validates IDs, relationships, positive quantity, active status and DB price; cart is not reserved. Authenticated checkout confirms valid USD quote, then availability and PostgreSQL row locks/transaction create reservation and pending order. States ACTIVE → CONFIRMED / RELEASED / EXPIRED. Proposed configurable 15-minute deadline must fit provider lifecycle; time alone never releases a pending payment hold. Verified capture alone converts eligible warehouse allocations once, decrementing on_hand and reserved with finance/audit. With 5 available, reservation 3 succeeds and competing request 4 fails. Add source routing and durable manual supplier backend; BD08 submits supplier confirmation after payment. Test fake IDs, DevTools prices, shortage, last-unit race, rollback, retries, expired holds, duplicate/late events and once-only sale. Acceptance: no oversell/double deduction/unresolved orphan.

### Stage 7 — Payment and 3D Secure

External Hosted Payment Page; never receive/store PAN/CVV. Verify merchant eligibility, USD, Visa and Mastercard only, 3DS, signed notifications and server inquiry. Flow: pending order/attempt → hosted bank/3DS → signature + exact amount/currency/order/account/status verification → idempotent capture settlement → paid/warehouse sale/finance/invoice → supplier confirmation under BD08. Customer success page is not evidence; OTP is not universal. Validate PCI scope with qualified parties. Test success/decline/3DS/network/browser closure, forged/duplicate/late events, money mismatch, second charge, DB crash, full/partial refunds and reconciliation. Acceptance: actual authorized sandbox evidence and applicable provider/commercial approvals; activation needs explicit authorization.

### Stage 8 — Checkout records and fraud controls

Record nonsecret checkout ID, user/order, UTC timestamps, risk events and proportionate IP/browser data under privacy policy. Never record session secrets. Proxy/VPN/datacenter/geographic/automation signals need review, not universal VPN blocking. No client-program inspection/closure or default screen recording; broader recording needs privacy assessment/consent. Test changed IP, stolen/other-user/expired sessions, checkout floods, automation, parallel login and step-up. Acceptance: secure traceable session and proportionate risk decisions.

### Stage 9 — Administration

Source settings (warehouse address/location, phone/email independently of hosting; supplier origin/contact), structured external delivery reports; no voluntary cancellation/returns/exchanges, preserving legal/payment/dispute remedies and merchant resolution. Dashboard: total sales/orders/pending, available/reserved stock, expected/actual gross profit, refunds, alerts. Manage catalog/orders/staff with separate finance/product/warehouse/supplier/order/security grants. Test role matrix, product/order changes, refunds, separation of duties and backend enforcement independently from UI. Acceptance: no permission leakage.

### Stage 10 — Finance

Automated tax module deferred; legal tax obligations remain with approved manual treatment. Separate display JOD/KWD, USD capture and provider settlement, preserving FX. Costs, selling price, discounts, payment/shipping fees, estimated/actual profit and immutable order-item snapshots. Daily/monthly/country revenue/COGS/gross profit/cost/refund reports with approved FX/tax/fees. Example: 20.000 - 10.000 - 2.000 - 1.000 - 0.500 = 6.500 JOD estimated profit before other costs/taxes; this is display arithmetic, not USD settlement. Test profit/discount/fees, partial refunds, currencies, cost changes and provider reconciliation. Acceptance: reference scenarios match.

### Stage 11 — Promotions and coupons

Product/category/time/quantity/country/customer promotions with ID/type/discount/start/end/usage/eligibility/status. Backend pricing and stacking policy. Test expired/fake/duplicate/ineligible coupons, browser discount tampering, concurrent usage limits and nonnegative prices. Acceptance: confirmed cart and order display totals agree; immutable FX yields matching USD charge under rounding rules.

### Stage 12 — Audit and reporting

Record PRODUCT_CREATED/UPDATED/ARCHIVED; INVENTORY_RESERVED/RELEASED/ADJUSTED; ORDER_CREATED/PAID/CANCELLED; PAYMENT_STARTED/SUCCEEDED/FAILED; REFUND_REQUESTED/COMPLETED; USER_LOGIN/LOGOUT/LOGIN_FAILED; ADMIN_PERMISSION_CHANGED; PROMOTION_CREATED/UPDATED, plus supplier/allocation/shipment events. Actor/entity ID, UTC time, nonsecret before/after, result and correlation ID in centralized access-controlled retained storage; WORM when required. Test sensitive-event coverage, normal deletion denial, no password/PAN/CVV/session leakage, filter/export. Acceptance: identify who changed what and when.

### Stage 13 — Prelaunch verification

Reference targets: OWASP ASVS 5.0 / API Security Top 10 and merchant-specific payment/PCI scope; verify current standards at implementation. Vitest, Supertest, Playwright, ZAP, Semgrep, SCA, load/concurrency/recovery. Gate: Lint → Typecheck → Unit → Integration → Security → Review → Staging → E2E/Regression → Approval → Production. Target 90% critical-business-logic coverage plus every money/stock transition, all mandatory tests pass, no discovered unresolved Critical/High finding, no oversell/double deduction, restored backup and independent penetration test before commercial launch. Acceptance: signed results and decisive risks closed.

### Stage 14 — Deployment, monitoring and operations

Staging, final checks, production secrets/provider/network settings, backups/restore, alerts, gradual rollout/rollback. Monitor payment errors, webhook duplication, failed logins, stock conflicts, API latency, DB/backup errors and reconciliation mismatches. Test smoke/recovery/rollback/alerts/payment matching. Acceptance: documented operating indicators and incident response plan, legal/provider/source readiness and explicit launch approval.

## E. Critical engineering details

### Recommended order flow (BD08 supersedes former confirm-first default)

```text
Product Selection → Anonymous Cart → Cart Confirmation → Google / Apple Authentication
→ Confirm Display Total + Expiring USD FX Quote + Shipping + Pending-Supplier Disclosure
→ Backend Checkout Validation → Source Allocation + Atomic Warehouse Reservation + Durable Supplier Intents
→ Pending Order + Attempt → Conditional Hosted Immediate Capture + 3DS
→ Signed Webhook + Provider Inquiry → Idempotent Paid Settlement + Eligible Warehouse Sale + Finance/Audit
→ Supplier Confirmation → Alternative Sourcing if Needed
→ Approved Available-Item Fulfillment + Original-USD Partial/Full Refund Resolution
→ Source-Ready Shipments / Tracking / Reconciliation / Customer Notifications
```

Keep independent payment-attempt IDs/references/states and provider-scoped unique event/transaction guards. Use transactional outbox for post-commit work and unique invoice effects. Warehouse reservation increments reserved only; verified sale decrements on_hand and reserved once. Reconcile late/cancelled outcomes with explicit compensation. Snapshot price/discount/cost/currency/tax at order creation. Approve provider stock-hold and pending-bank escalation rules before production.

### Mandatory security rules

No React/Git secrets, full card/CVV storage, redirect-based payment confirmation, trusted client prices/discounts, stock edits outside transactions/journal, cross-user access, plaintext passwords, arbitrary financial deletion, deployment with failed mandatory CI, frontend-only authorization, skipped dependency/container scans, absolute-security claims, session/API secrets in logs, unauthorized third-party penetration tests or duplicate webhook/charge effects.

| Data | Protection |
|---|---|
| Approved staff passwords | Argon2id |
| Sensitive DB fields | TLS/at-rest encryption; risk-based field encryption |
| Public images | Optimization/access policy/optional watermark; copying cannot be eliminated |
| Private files | Private storage + expiring signed URLs |
| Sessions | HttpOnly/Secure/SameSite cookies + server revocation |
| API secrets | Secrets Manager |
| DB traffic | TLS + private networking |
| Backups | Encryption/access control/restore drills |
| Administration | MFA + RBAC + backend resource/action authorization |

## F. Critical CI test inventory

SQLi/XSS/CSRF/access control/IDOR; identity/sensitive actions/role changes; every endpoint unauthenticated, wrong-role and wrong-owner; variant/product/server price/availability; last-piece races; reservation/payment/settlement/invoice/refund idempotency; DB failure/rollback/retry; expiry with pending/late payment; forged/duplicate/unordered/mismatched callbacks; historical prices after catalog edit; concurrent coupon usage; upload size/type; full/partial refunds and stock/finance matching; Arabic RTL / English LTR mobile/desktop/accessibility; checkout network loss/recovery; backup restoration with integrity and audit checks. Add BD01–BD13 scenario obligations in verification.md; documentary checks are not CI runtime evidence.

## G. Proposed repository structure (not created)

```text
ecommerce/
├── AGENTS.md
├── ECOMMERCE_MASTER_REFERENCE.md
├── apps/
│   ├── storefront/           # React + TS customer
│   ├── admin/                # React + TS staff
│   └── api/                  # NestJS secured backend
├── packages/
│   ├── shared-types/
│   └── validation/
├── infrastructure/
├── tests/
│   ├── e2e/
│   ├── integration/
│   ├── security/
│   └── load/
└── docs/
    ├── architecture/
    ├── decisions/
    ├── test-reports/
    └── stage-approvals/
```

Choose structure after Stage 0 acceptance; this diagram does not prove files exist.

## H. End-stage report template

```text
Stage: [number + title]
Scope delivered:
Files created/changed:
Architecture and security decisions:
Tests added:
Commands actually run:
Results (Passed / Failed / Not run, with reasons):
Database and migration checks:
Security review findings:
Unresolved issues and severity:
Acceptance criteria met:
Ready for owner approval: Yes/No
Next proposed stage (do not begin before approval):
```

## I. Reference sources

Historical reference links, not refreshed capability/legal evidence in this revision:

- PostgreSQL locking: https://www.postgresql.org/docs/current/explicit-locking.html
- OWASP ASVS: https://asvs.owasp.org/
- OWASP API Security: https://owasp.org/API-Security/
- Session management: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
- SQL injection: https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html
- MyFatoorah (candidate only): https://docs.myfatoorah.com/
- PCI SSC: https://www.pcisecuritystandards.org/
- Codex workflow: https://developers.openai.com/cookbook/examples/codex/iterating-development-workflows-with-codex

Current project status: Stage 0 documentation only, acceptance FAIL pending decisions/owner approval. Stage 1 has not started. No business service implemented/tested. Revalidate provider/dependency/standard facts at implementation; no legal/security/compliance certification is made.

## Revision implementation constraints

The detailed Stage 0 model in [domain-model.md](docs/architecture/domain-model.md) and [workflows.md](docs/architecture/workflows.md) distinguishes display, USD charge and provider settlement currencies. Proposed decimal precision, quote expiry/retry, refund allocation and finance reconciliation must be approved and tested in their feature stages. The legacy JOD profit example is display-currency arithmetic only, not a USD capture or settlement assertion.

Stages 0–14 retain their sequence. Stage 1 may prepare isolated local development without selecting hosting; staging/production infrastructure requires later explicit authorization and hosting/data-region review. Stage 2 models external identities, anonymous carts, FX snapshots and warehouse/report records. Stages 3/4 enforce the Google/Apple boundary. Stage 7 validates USD hosted Visa/Mastercard only, refunds and chargebacks. Stage 9 adds external-delivery reports and warehouse settings. Stage 10 adds display/USD/settlement reconciliation; automated tax implementation remains deferred without removing tax duties. Exceptional physical remedies remain distinct from voluntary returns/exchanges, which are disallowed.

## Hybrid release baseline — 2026-11-21

Version 1.2 records the owner's requested change from a proposed single stock pool to hybrid fulfillment from the first release. B01–B07 remain binding. B08 still separates hosting from dispatch configuration; its physical warehouse requirement applies only to active warehouse sources. A supplier-only operation does not need a merchant-owned warehouse. Commercial registration and merchant account configuration are supported production-readiness records, not prerequisites for local development or authorized sandbox testing. Applicable legal/provider approvals are mandatory before production payment activation. Synthetic warehouses/suppliers and simulated adapters suffice locally; provider-issued test access may be required for real sandbox calls. Stage 0 remains FAIL pending design decisions and owner acceptance; this scope authorization is not Stage 1 approval. Production merchant registration/account approval is not a local-development gate. Provider selection requires merchant-specific evidence when pursued before integration; missing production onboarding cannot block synthetic local work after Stage 0 design acceptance.

| ID | Required hybrid release behavior | Detailed authority |
|---|---|---|
| H01 | Warehouse fulfillment, multiple warehouses and inventory locations; per-location atomic PostgreSQL reservations and no overselling | [Domain](docs/architecture/domain-model.md), [workflows](docs/architecture/workflows.md) |
| H02 | Dropshipping fulfillment, multiple suppliers, versioned supplier product offers/availability/costs; supplier-reported availability is not guaranteed reserved stock | [Requirements](docs/architecture/requirements.md), [domain](docs/architecture/domain-model.md) |
| H03 | Warehouse, Dropshipping and Hybrid modes on one product/variant identity; multiple sources per variant, multi-supplier orders, mixed-source orders and multiple shipments | [Domain](docs/architecture/domain-model.md) |
| H04 | Durable supplier purchase orders, manual supplier confirmations as a required path; optional supplier API integrations, no blind retry of unknown supplier orders | [Boundaries](docs/architecture/system-design.md), [workflows](docs/architecture/workflows.md) |
| H05 | Supplier stock rejection, supplier timeout, supplier price changes, cancellation and recovery/compensation with immutable evidence | [Workflows](docs/architecture/workflows.md) |
| H06 | Compare authorization/capture versus immediate capture as historical alternatives; BD08 now selects conditional collection before supplier confirmation with explicit owner commercial-risk acceptance | [Payment](docs/architecture/payment-feasibility.md) |
| H07 | Fulfillment allocations and order fulfillment groups; warehouse-to-customer and supplier-to-customer external delivery, tracking and structured delivery reports | [Domain](docs/architecture/domain-model.md), [workflows](docs/architecture/workflows.md) |
| H08 | Partial fulfillment, supplier fulfillment failure after payment, refunds/reconciliation and duplicate supplier order prevention; no duplicate charge or incorrect warehouse deduction | [Verification](docs/architecture/verification.md) |
| H09 | Supplier/warehouse scoped permissions, credential security, validated supplier data, minimal delivery disclosure and audit | [Security](docs/architecture/security-privacy.md) |
| H10 | Local development without a physical warehouse, commercial registration or configured merchant account; production legal/provider approvals and source readiness remain mandatory | [Requirements](docs/architecture/requirements.md) |

### Revised scope and dependencies within stages 0–14

This section extends the existing stage descriptions without adding, removing or reordering stages. Stage 0 reviews hybrid requirements, source-aware ERD, supplier/payment failure flows, threat model and open operating choices. Stage 1 supports synthetic local supplier/warehouse fixtures and future supplier secrets separation. Stage 2 models the source tables above with scoped FKs, immutable costs, quantity/uniqueness guards and supplier inbox/outbox. Stage 3 enforces warehouse/supplier action and resource grants. Stage 4 exposes split delivery estimates, confirmation/pending and partial progress using fixtures until Stages 6/7/9. Stage 5 manages multiple warehouses/locations, offers and supplier freshness. Stage 6 implements source routing, warehouse reservations, durable manual supplier confirmation/PO orchestration, timeout/rejection/price compensation and simulated payment contracts. Stage 7 proves the selected hosted USD Visa/Mastercard + 3DS payment timing policy in an authorized sandbox, including authorization/capture only if verified. Stage 8 extends abuse limits to supplier holds and callbacks. Stage 9 delivers staff supplier/warehouse operations, groups/shipments/tracking/reports and partial cancellation. Stage 10 reconciles supplier commitments, costs, payables and cancellations separately from customer USD payments/payouts. Stage 11 preserves discount/refund component allocations across groups. Stage 12 governs source and shipment audit. Stage 13 proves mixed-source, multi-supplier/multi-warehouse concurrency and fault recovery. Stage 14 requires operating approvals, source readiness and reconciliation/alert runbooks.

Required supplier backend operations belong in Stage 6 even when the admin UI arrives in Stage 9. Optional live supplier API adapters may follow an approved supplier contract; the manual path makes the hybrid release independent of those integrations. No live hybrid checkout before Stage 7 evidence and Stage 9 operational readiness. Supplier failure does not initiate a second customer charge. Warehouse sale movements occur once per active reserved allocation upon verified capture; supplier allocations never decrement warehouse inventory. Authorization alone does not sell stock. Paid is a money fact, never proof of supplier commitment or complete delivery.

Operational values remain unresolved: actual suppliers/locations and domestic service regions, routing weights/splits, supplier commitment enforceability, freshness/confirmation SLAs, provider capabilities/hold periods, loss limits and approval authorities, partial-fulfillment consent, supplier settlement and lawful processor handling. International direct-to-customer delivery is deferred under BD02. See Q15–Q20; no provider or fixed exchange rate is selected.

## Stage 0 v1.3 business decisions — 2026-11-22

BD01–BD13 are owner-approved decisions from the current request. Preserve B01–B08 and H01–H10 except the explicit BD08 timing supersession and BD02 first-release shipping boundary. This is architecture/documentation approval only, not Stage 0 acceptance, application implementation, provider selection or production activation.

| ID | Approved business decision | Design authority / remaining values |
|---|---|---|
| BD01 | Actual suppliers are not selected. Support multiple suppliers and configurable manual or API integrations without a specific supplier dependency; manual operations required, APIs optional | requirements.md / system-design.md; actual contracts before source activation |
| BD02 | Domestic fulfillment in Jordan and Kuwait from eligible local sources per market. Cross-border and international direct-to-customer shipping are outside release one; preserve extensibility | workflows.md; actual domestic sources/regions before dispatch |
| BD03 | Configurable rule-based sourcing: product availability, total fulfillment cost, delivery time, supplier reliability, source eligibility and service region. No unnecessary AI/ML | workflows.md; weights/priorities/tie-break/split values open |
| BD04 | Supplier rejection triggers eligible alternative sourcing first. Never silently alter customer prices, quantities or material delivery terms | workflows.md; consent/approval procedures open |
| BD05 | Preserve JOD for Jordan / KWD for Kuwait display and USD charge, immutable conversion/FX records. No payment provider selected; no fixed exchange rate | domain-model.md / payment-feasibility.md; FX source/TTL and merchant evidence open |
| BD06 | Role-based Store Owner / Super Admin, Product Management, Warehouse Operations, Supplier Operations, Order Management, Finance, Security and Audit; backend action-level and resource-level authorization | requirements.md; detailed grants/refund approval thresholds open |
| BD07 | Actual warehouse locations/counts not finalized. Multiple warehouses/inventory locations supported; no owned physical warehouse required locally | domain-model.md; actual active-source origin/contact before dispatch, independently of hosting |
| BD08 | Owner selects immediate payment collection before supplier confirmation, superseding the former prohibition/default. Owner-selected commercial risk, not implemented or provider-approved capability | Conditional hosted Visa/Mastercard + 3DS, verified capture, pending-supplier disclosure, post-payment confirmation, alternatives, partial fulfillment, partial/full refunds, reconciliation, notification and funded risk controls. No actual collection without provider-specific validation, refund capability, applicable legal approval and explicit activation authorization |
| BD09 | No voluntary customer cancellation baseline. Preserve mandatory legal rights, payment-error remedies, chargebacks and merchant-initiated unavailable-item resolution | requirements.md / workflows.md; jurisdiction/process review before live commerce |
| BD10 | Shipping depends on delivery company, shipment origin, destination region, weight, fulfillment source and number of shipments. Show charges before payment | workflows.md / domain-model.md; tariffs and allocation rules open |
| BD11 | If alternatives fail continue eligible available items and appropriate partial refund for unavailable items plus associated charges. Full refund if none can fulfill or law requires; partial shipment does not automatically satisfy consent/notification/legal obligations | Original immutable USD payment allocation only, never new FX; allocation rules, refund deadlines and customer procedures open |
| BD12 | Supplier-specific configurable confirmation SLAs bounded by configurable global maximum; timeout, unknown acknowledgment, escalation and manual reconciliation. Timeout never proves cancellation | workflows.md; actual SLA durations/global maximum open |
| BD13 | Merchant absorbs supplier increases within approved configurable loss threshold; above threshold try alternatives, require appropriate approval, then approved partial/full refund if fulfillment cannot proceed. Never auto-charge customer extra | workflows.md; actual loss thresholds, currency/scope and approval authorities open |

### Design acceptance versus operational readiness

Stage 0 must obtain explicit owner acceptance of this design, diagrams, threat controls, remaining technical choices and design policies (Q01–Q10/Q14–Q20); BD17/BD18 now approve the core stack, modular monolith and local environment, without approving versions or the whole stage. BD01–BD13 are resolved business direction; do not reopen payment timing, domestic scope, role families or unavailable-item resolution as undecided.

Operational values may close later: actual suppliers/warehouse locations and contact data before active-source dispatch; supplier SLA durations/global maximum, loss/refund approval thresholds, shipping allocation rules, refund deadlines, notification and consent procedures before affected checkout/fulfillment activation; actual provider capability/refund/idempotency evidence and authorized sandbox access before integration; applicable registration, legal/provider merchant approvals and consumer-protection/tax/manual-invoice compliance before production payments. No legal conclusion or fixed values are invented. Missing safety-critical operational configuration blocks affected activation, not synthetic local development after Stage 0 acceptance.

Primary risk: captured funds may precede stock/cost commitment. Require approved exposure/outstanding-paid-unconfirmed limits, funded original-USD refund capacity independent of supplier reimbursement, aging alerts, scoped collection circuit breaker, reconciliation and staffed escalation. Actual limits/funding procedures require approval. No owned warehouse, registration or production merchant account is a local-fixture prerequisite. Stage 0 remains FAIL until explicit acceptance; successful documentation checks authorize only reviewed commit/push on docs/stage-0-revision, no merge or Stage 1.

## Stage 0 v1.4 owner decisions — 2026-11-22

These decisions extend, without removing, B01–B08, H01–H10 and BD01–BD13. Prior dated decisions and links remain history; the approved core stack/local environment and initial catalog direction below close those specific choices only. Stage 0 acceptance remains pending (FAIL); no Stage 1 execution is authorized.

| ID | Approved owner decision | Authority / remaining values |
|---|---|---|
| BD14 | Finance staff handle authorized refunds. Large refunds require additional Store Owner approval. Use configurable thresholds and separate request/approval/execution permissions, audit evidence and duplicate/excess-refund safeguards. Internal approval must not prevent legally required refunds within applicable deadlines | requirements.md / workflows.md / security-privacy.md; monetary threshold, denomination/boundary, aggregation window, approval coverage and lawful escalation procedure remain unselected before affected activation |
| BD15 | Minimum-cost local development using Ubuntu and free local tools wherever practical. No paid hosting, production environment, commercial provider subscription or production merchant account is required for Stage 1 local development. Production operating costs remain undecided | system-design.md / stage-plan.md; no paid service procurement or production readiness inferred |
| BD16 | Initial release targets fewer than 100 products. Keep the relational catalog extensible; avoid unnecessary distributed infrastructure or specialized search services. Product count does not imply traffic, concurrency, uptime or capacity targets | requirements.md / system-design.md; variants/source offers are not duplicate products, operational scale/load targets remain open |
| BD17 | Approve React, TypeScript, NestJS, PostgreSQL, Prisma, Redis and Docker. Retain the modular monolith backend and logically separated storefront/admin with backend-enforced permissions. Document responsibilities/tradeoffs; dependency versions await Stage 1 compatibility review | system-design.md; this does not approve Tailwind, test tool choices, CI/CD configuration, a cloud vendor or deployment |
| BD18 | Approve Ubuntu with Docker Engine and Docker Compose locally. Isolate database/Redis networks, use persistent PostgreSQL storage and an approved backup/restore strategy, avoid unnecessary published DB/Redis services, exclude secrets from Git/images and review Docker socket access, privileges, mounts, image provenance and development configuration. No real customer or payment data in local fixtures | security-privacy.md / stage-plan.md; backup retention/restore targets, host resources and exact versions/configuration still require review before implementation |

See [Stage 1 learning checklist](docs/architecture/stage-plan.md#stage-1-learning-checklist--v14): explain every future implementation decision and test after each step. This is planning, not instructions to run Stage 1 now. Preserve immutable FX/original-USD refunds, hosted Visa/Mastercard/3DS, supplier/warehouse separation, domestic routing and all approval gates. Do not infer refund authority from a role name or treat minimum cost as permission to drop security or backup tests.


## Active Stage 0 v1.5 supersession — 2026-11-23

The owner approved the [release-one Kuwait manual-wallet design](docs/architecture/release-v1.5.md). This supersedes historical card-only (B03), JOD/USD/FX (B04/BD05), two-country launch (BD02), card-first capture (BD08), and Google/Apple-only (B05) requirements. For release one use KWD-only pricing/receipts/refunds, manual Finance verification, prepared customer-to-Finance WhatsApp requiring Send, instant Finance dashboard order, separate Sales WhatsApp and Finance-to-Sales dashboard handoff after verified funds, and Google, Apple or phone sign-in plus mandatory verified phone OTP for every customer. Earlier tables are preserved for audit history, not current release-one direction. Stage 0 is still pending final architecture acceptance, Stage 1 prohibited.
